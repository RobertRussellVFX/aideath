// Socket.IO event handlers for AIDeath.
import { v4 as uuidv4 } from 'uuid';
import { GameRoom } from './gameRoom.js';
import { judgeResponse } from './aiService.js';
import { recordResponse, recordAiSuggestion } from './badges.js';
import accountStore from './accountStore.js';

export default function attachSocketHandlers(io, gameRooms, playerConnections) {
  // Locate the room (and code) a given player belongs to.
  const findRoom = (playerId) => {
    for (const [code, room] of gameRooms.entries()) {
      if (room.getPlayer(playerId)) return { room, roomCode: code };
    }
    return { room: null, roomCode: null };
  };

  const broadcastState = (room) => {
    io.to(room.roomCode).emit('roomUpdate', room.serializeState());
  };

  io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    // ---- recover an account from its restore code --------------
    socket.on('recoverAccount', ({ code } = {}) => {
      const account = accountStore.getByCode(code);
      if (!account) {
        socket.emit('error', { message: 'No account found for that restore code.' });
        return;
      }
      // Send the full account (incl. code) back to this socket only.
      socket.emit('accountReady', accountStore.serializeForOwner(account));
    });

    // ---- join / create -----------------------------------------
    socket.on('joinRoom', ({ playerName, roomCode, isPublic, accountId } = {}) => {
      const name = (playerName || '').trim();
      if (!name) {
        socket.emit('error', { message: 'A name is required to join.' });
        return;
      }

      // Resolve the durable account: reuse the one the client sent, else create
      // a fresh one. The account carries badges + lifetime stats across games.
      let account = accountStore.getById(accountId);
      if (!account) {
        account = accountStore.createAccount(name);
      } else {
        accountStore.touchName(account.id, name);
      }

      const playerId = uuidv4();
      playerConnections.set(socket.id, playerId);

      let room;
      if (roomCode && gameRooms.has(roomCode.toUpperCase())) {
        room = gameRooms.get(roomCode.toUpperCase());
        roomCode = room.roomCode;
        if (room.phase !== 'lobby') {
          socket.emit('error', { message: 'That game is already in progress.' });
          return;
        }
      } else if (roomCode) {
        socket.emit('error', { message: 'Room not found.' });
        return;
      } else {
        roomCode = uuidv4().substring(0, 6).toUpperCase();
        room = new GameRoom(roomCode, io, isPublic !== false);
        gameRooms.set(roomCode, room);
      }

      if (!room.addPlayer(playerId, name, socket.id, account)) {
        socket.emit('error', { message: 'Room is full.' });
        return;
      }

      socket.join(roomCode);
      // Hand the account (incl. restore code) back to this socket only so the
      // client can persist it; never broadcast the code to other players.
      socket.emit('accountReady', accountStore.serializeForOwner(account));
      socket.emit('roomJoined', { ...room.serializeState(), playerId });
      socket.to(roomCode).emit('roomUpdate', room.serializeState());
      console.log(`Player ${name} joined room ${roomCode} (${room.players.length} players)`);
    });

    // ---- lobby settings (host only) ----------------------------
    socket.on('updateSettings', (partial) => {
      const playerId = playerConnections.get(socket.id);
      if (!playerId) return;
      const { room } = findRoom(playerId);
      if (!room || !room.isHost(playerId) || room.phase !== 'lobby') return;

      room.updateSettings(partial || {});
      broadcastState(room);
    });

    // ---- start game (host only) --------------------------------
    socket.on('startGame', () => {
      const playerId = playerConnections.get(socket.id);
      if (!playerId) return;
      const { room } = findRoom(playerId);
      if (!room || !room.isHost(playerId)) {
        socket.emit('error', { message: 'Only the host can start the game.' });
        return;
      }
      if (!room.canStart()) {
        socket.emit('error', { message: 'Need at least 2 players to start.' });
        return;
      }

      room.resetForGame(); // new game: scores back to 0, round counter restarts
      const pickerId = room.beginRound();
      const picker = room.getPlayer(pickerId);
      io.to(room.roomCode).emit('promptPhase', {
        ...room.serializeState(),
        currentPickerId: pickerId,
        pickerName: picker?.name || '',
      });
      console.log(`Round ${room.roundNumber} in ${room.roomCode}; picker = ${picker?.name}`);
    });

    // ---- next round (host only) --------------------------------
    socket.on('nextRound', () => {
      const playerId = playerConnections.get(socket.id);
      if (!playerId) return;
      const { room } = findRoom(playerId);
      if (!room || !room.isHost(playerId)) return;
      if (room.phase !== 'results' || room.isFinalRound()) return;

      const pickerId = room.beginRound();
      const picker = room.getPlayer(pickerId);
      io.to(room.roomCode).emit('promptPhase', {
        ...room.serializeState(),
        currentPickerId: pickerId,
        pickerName: picker?.name || '',
      });
      console.log(`Round ${room.roundNumber}/${room.settings.roundsPerGame} in ${room.roomCode}; picker = ${picker?.name}`);
    });

    // ---- prompt selection (picker only) ------------------------
    socket.on('selectPrompt', ({ prompt } = {}) => {
      const playerId = playerConnections.get(socket.id);
      if (!playerId) return;
      const { room } = findRoom(playerId);
      if (!room || room.phase !== 'promptSelect') return;
      if (room.currentPickerId !== playerId) {
        socket.emit('error', { message: "It's not your turn to pick the prompt." });
        return;
      }

      room.onTimeUp = () => startJudging(room);
      room.startWriting(prompt);
      io.to(room.roomCode).emit('gameStarted', {
        prompt: room.currentPrompt,
        timeLimitSec: room.settings.timeLimitSec,
        timeRemaining: room.timeRemaining,
        wordLimit: room.settings.wordLimit,
      });
      console.log(`Writing started in ${room.roomCode}: "${room.currentPrompt}"`);
    });

    // ---- submit story ------------------------------------------
    socket.on('submitStory', ({ story } = {}) => {
      const playerId = playerConnections.get(socket.id);
      if (!playerId) return;
      const { room, roomCode } = findRoom(playerId);
      if (!room || room.phase !== 'writing') {
        socket.emit('error', { message: 'You can only submit during the writing phase.' });
        return;
      }

      const allIn = room.submitStory(playerId, story);
      io.to(roomCode).emit('storySubmitted', {
        totalSubmitted: room.submissions.size,
        totalPlayers: room.players.length,
      });

      if (allIn) startJudging(room);
    });

    // ---- return to lobby (host only) ---------------------------
    socket.on('returnToLobby', () => {
      const playerId = playerConnections.get(socket.id);
      if (!playerId) return;
      const { room } = findRoom(playerId);
      if (!room || !room.isHost(playerId)) return;

      room.resetForLobby();
      io.to(room.roomCode).emit('returnedToLobby', room.serializeState());
    });

    // ---- disconnect --------------------------------------------
    socket.on('disconnect', () => {
      const playerId = playerConnections.get(socket.id);
      if (playerId) {
        const { room, roomCode } = findRoom(playerId);
        if (room) {
          const wasWriting = room.phase === 'writing';
          room.removePlayer(playerId);

          if (room.players.length === 0) {
            room.clearTimer();
            gameRooms.delete(roomCode);
          } else {
            broadcastState(room);
            // If everyone remaining has already submitted, advance judging.
            if (wasWriting && room.allSubmitted()) startJudging(room);
          }
        }
        playerConnections.delete(socket.id);
      }
      console.log('User disconnected:', socket.id);
    });
  });

  // Run the dramatic, sequential judging flow for a room.
  async function startJudging(room) {
    if (room.phase === 'judging' || room.phase === 'results') return;
    room.clearTimer();
    room.phase = 'judging';

    const order = room.getJudgingOrder();
    io.to(room.roomCode).emit('judgingStarted', {
      prompt: room.currentPrompt,
      order: order.map((o) => ({ playerId: o.playerId, name: o.name })),
    });

    const results = [];
    for (const entry of order) {
      // Player may have left mid-judging.
      const player = room.getPlayer(entry.playerId);
      if (!player) continue;

      io.to(room.roomCode).emit('judgingPlayer', {
        playerId: entry.playerId,
        name: entry.name,
        story: entry.story,
      });

      const verdict = await judgeResponse(room.currentPrompt, entry.name, entry.story);

      // Scoring + badges.
      if (verdict.survived) player.score += 1;
      const keywordBadges = recordResponse(player, entry.story);
      const aiBadges = recordAiSuggestion(player, verdict.badgeSuggestion);
      const newBadges = [...keywordBadges, ...aiBadges];

      // Persist progress to the durable account: merge new badges, record the
      // round outcome (wins/games/streak), and refresh the player's stats view
      // so roundComplete shows the updated lifetime numbers.
      if (player.accountId) {
        accountStore.addBadges(player.accountId, newBadges);
        accountStore.recordRound(player.accountId, verdict.survived);
        const acct = accountStore.getById(player.accountId);
        if (acct) player.stats = { ...acct.stats };
      }

      const result = {
        playerId: entry.playerId,
        name: entry.name,
        story: entry.story,
        survived: verdict.survived,
        roleplay: verdict.roleplay,
        reasoning: verdict.reasoning,
        newBadges,
      };
      results.push(result);

      io.to(room.roomCode).emit('judgeResult', result);
    }

    room.roundResults = results;
    room.phase = 'results';
    io.to(room.roomCode).emit('roundComplete', {
      results,
      players: room.serializePlayers(),
      roundNumber: room.roundNumber,
      totalRounds: room.settings.roundsPerGame,
      gameOver: room.isFinalRound(),
    });
    console.log(`Judging complete in ${room.roomCode} (round ${room.roundNumber}/${room.settings.roundsPerGame})`);
  }
}

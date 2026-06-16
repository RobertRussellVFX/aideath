// GameRoom — manages a single AIDeath lobby and its round lifecycle.
import { initPlayerStats } from './badges.js';

export const PRESET_PROMPTS = [
  'You are a gladiator in the colosseum. A lion approaches you. What do you do?',
  'Gravity has just switched off. Everything is floating away. How do you survive?',
  'Chickens have grown hands and are breaking into your house. What do you do?',
  'The plane you are on is crashing into the ocean. What do you do?',
  'A human-sized platypus has just stolen your wallet. How do you get it back?',
  'A wizard challenges you to a magic duel, but you have no magic. What do you do?',
  "You're locked in a cell and all you have is a ball of mozzarella. How do you escape?",
  'You wake up in a tank slowly filling with water. What do you do?',
  'A volcano is erupting and the lava is heading for your village. How do you survive?',
  "You're being chased through the mall by 100 angry kittens. What do you do?",
  'A T-rex has escaped the zoo and spotted you. How do you survive?',
  'You are trapped in an elevator with a hungry shark (don\'t ask how). What do you do?',
];

export const MAX_PLAYERS = 8;

const DEFAULT_SETTINGS = {
  promptPicker: 'rotating', // 'host' | 'rotating' | 'random'
  timeLimitSec: 120,
  wordLimit: 100,
  roundsPerGame: 3,
  isPublic: true,
};

export const ROUNDS_OPTIONS = [1, 3, 5];

export function getRandomPrompt() {
  return PRESET_PROMPTS[Math.floor(Math.random() * PRESET_PROMPTS.length)];
}

export class GameRoom {
  constructor(roomCode, io, isPublic = true) {
    this.roomCode = roomCode;
    this.io = io;
    this.players = [];
    this.hostId = null;
    this.phase = 'lobby'; // 'lobby' | 'promptSelect' | 'writing' | 'judging' | 'results'
    this.settings = { ...DEFAULT_SETTINGS, isPublic: isPublic !== false };

    this.roundNumber = 0;
    this.pickerIndex = -1; // advances each round for 'rotating'
    this.currentPickerId = null;
    this.currentPrompt = '';
    this.submissions = new Map(); // playerId -> story
    this.roundResults = [];

    this.timeRemaining = 0;
    this.timer = null;
    this.onTimeUp = null; // set by the socket layer to drive judging
    this.createdAt = new Date();
  }

  // ---- players -------------------------------------------------

  addPlayer(playerId, playerName, socketId, account = null) {
    if (this.players.length >= MAX_PLAYERS) return false;

    const player = {
      id: playerId,
      name: playerName,
      socketId,
      accountId: account?.id || null,
      score: 0,
      // Seed earned badges + lifetime stats from the durable account so they
      // show up immediately and aren't re-awarded (award() dedupes by id).
      badges: account?.badges ? account.badges.map((b) => ({ ...b })) : [],
      stats: account?.stats ? { ...account.stats } : null,
      wordStats: { keywordCounts: {}, responses: 0, totalWords: 0, shortResponses: 0, longResponses: 0 },
      aiSuggestions: [],
      story: '',
    };
    initPlayerStats(player);
    this.players.push(player);
    if (!this.hostId) this.hostId = playerId;
    return true;
  }

  removePlayer(playerId) {
    this.players = this.players.filter((p) => p.id !== playerId);
    this.submissions.delete(playerId);

    // Reassign host if the host left.
    if (this.hostId === playerId) {
      this.hostId = this.players[0]?.id || null;
    }
    if (this.players.length === 0) this.clearTimer();
  }

  getPlayer(playerId) {
    return this.players.find((p) => p.id === playerId);
  }

  isHost(playerId) {
    return this.hostId === playerId;
  }

  // ---- settings ------------------------------------------------

  updateSettings(partial = {}) {
    const next = { ...this.settings };
    if (['host', 'rotating', 'random'].includes(partial.promptPicker)) {
      next.promptPicker = partial.promptPicker;
    }
    if (Number.isFinite(partial.timeLimitSec)) {
      next.timeLimitSec = Math.min(600, Math.max(30, Math.round(partial.timeLimitSec)));
    }
    if (Number.isFinite(partial.wordLimit)) {
      next.wordLimit = Math.min(500, Math.max(10, Math.round(partial.wordLimit)));
    }
    if (ROUNDS_OPTIONS.includes(partial.roundsPerGame)) {
      next.roundsPerGame = partial.roundsPerGame;
    }
    if (typeof partial.isPublic === 'boolean') {
      next.isPublic = partial.isPublic;
    }
    this.settings = next;
  }

  // ---- round lifecycle -----------------------------------------

  canStart() {
    return this.players.length >= 2 && this.phase === 'lobby';
  }

  /** Start a fresh game: zero per-game scores and restart the round counter. */
  resetForGame() {
    this.roundNumber = 0;
    this.pickerIndex = -1;
    this.players.forEach((p) => {
      p.score = 0;
    });
  }

  /** True once the round just played is the last one of the game. */
  isFinalRound() {
    return this.roundNumber >= this.settings.roundsPerGame;
  }

  /** Decide who picks the prompt and move into the promptSelect phase. */
  beginRound() {
    this.roundNumber += 1;
    this.currentPrompt = '';
    this.submissions.clear();
    this.roundResults = [];
    this.players.forEach((p) => {
      p.story = '';
    });

    this.currentPickerId = this.resolvePicker();
    this.phase = 'promptSelect';
    return this.currentPickerId;
  }

  resolvePicker() {
    if (this.players.length === 0) return null;
    switch (this.settings.promptPicker) {
      case 'host':
        return this.hostId;
      case 'random':
        return this.players[Math.floor(Math.random() * this.players.length)].id;
      case 'rotating':
      default:
        this.pickerIndex = (this.pickerIndex + 1) % this.players.length;
        return this.players[this.pickerIndex].id;
    }
  }

  /** Lock in the chosen prompt and start the writing timer. */
  startWriting(prompt) {
    this.currentPrompt = (prompt && prompt.trim()) || getRandomPrompt();
    this.phase = 'writing';
    this.submissions.clear();
    this.timeRemaining = this.settings.timeLimitSec;
    this.startTimer();
  }

  startTimer() {
    this.clearTimer();
    this.timer = setInterval(() => {
      this.timeRemaining -= 1;
      if (this.io) {
        this.io.to(this.roomCode).emit('timeUpdate', { timeRemaining: this.timeRemaining });
      }
      if (this.timeRemaining <= 0) {
        this.clearTimer();
        if (this.io) this.io.to(this.roomCode).emit('timeUp', {});
        if (this.onTimeUp) this.onTimeUp();
      }
    }, 1000);
  }

  clearTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Record a submission (enforcing the word limit). Returns true if all in. */
  submitStory(playerId, story) {
    const player = this.getPlayer(playerId);
    if (!player) return false;
    const limited = this.clampToWordLimit(story);
    player.story = limited;
    this.submissions.set(playerId, limited);
    return this.allSubmitted();
  }

  clampToWordLimit(story) {
    const words = (story || '').trim().split(/\s+/).filter(Boolean);
    if (words.length <= this.settings.wordLimit) return (story || '').trim();
    return words.slice(0, this.settings.wordLimit).join(' ');
  }

  allSubmitted() {
    return this.players.length > 0 && this.submissions.size >= this.players.length;
  }

  /** Build the ordered list of entries to judge (only players who are present). */
  getJudgingOrder() {
    return this.players.map((p) => ({
      playerId: p.id,
      name: p.name,
      story: this.submissions.get(p.id) || p.story || '',
    }));
  }

  resetForLobby() {
    this.clearTimer();
    this.phase = 'lobby';
    this.currentPrompt = '';
    this.currentPickerId = null;
    this.submissions.clear();
    this.roundResults = [];
    this.players.forEach((p) => {
      p.story = '';
    });
  }

  // ---- serialization -------------------------------------------

  serializePlayers() {
    // Never include accountId or the secret restore code — only public view.
    return this.players.map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      badges: p.badges,
      stats: p.stats || null,
    }));
  }

  serializeState() {
    return {
      roomCode: this.roomCode,
      hostId: this.hostId,
      phase: this.phase,
      settings: this.settings,
      players: this.serializePlayers(),
      currentPickerId: this.currentPickerId,
      currentPrompt: this.currentPrompt,
      roundNumber: this.roundNumber,
    };
  }

  getRoomInfo() {
    return {
      roomCode: this.roomCode,
      playerCount: this.players.length,
      maxPlayers: MAX_PLAYERS,
      phase: this.phase,
      isPublic: this.settings.isPublic,
      createdAt: this.createdAt,
    };
  }
}

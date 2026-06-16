import { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import config from './config';
import type {
  Account,
  JudgeResult,
  Phase,
  RoomInfo,
  RoomState,
  Settings,
} from './types';

const ACCOUNT_KEY = 'aideath.account';

function loadAccount(): Account | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_KEY);
    return raw ? (JSON.parse(raw) as Account) : null;
  } catch {
    return null;
  }
}

function saveAccount(account: Account) {
  try {
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(account));
  } catch {
    /* storage unavailable (private mode); account just won't persist */
  }
}

interface GameState {
  connected: boolean;
  phase: Phase;
  playerId: string;
  room: RoomState | null;
  error: string;
  // writing phase
  currentPrompt: string;
  wordLimit: number;
  timeRemaining: number;
  totalSubmitted: number;
  totalPlayers: number;
  hasSubmitted: boolean;
  // judging phase
  judgingOrder: { playerId: string; name: string }[];
  nowJudging: { playerId: string; name: string; story: string } | null;
  results: JudgeResult[];
  roundOver: boolean; // all verdicts revealed; waiting for host to advance
  roundNumber: number;
  totalRounds: number;
  gameOver: boolean; // the final round of the game has been judged
}

const initialState: GameState = {
  connected: false,
  phase: 'login',
  playerId: '',
  room: null,
  error: '',
  currentPrompt: '',
  wordLimit: 100,
  timeRemaining: 0,
  totalSubmitted: 0,
  totalPlayers: 0,
  hasSubmitted: false,
  judgingOrder: [],
  nowJudging: null,
  results: [],
  roundOver: false,
  roundNumber: 0,
  totalRounds: 3,
  gameOver: false,
};

export function useGame() {
  const socketRef = useRef<Socket | null>(null);
  const [state, setState] = useState<GameState>(initialState);
  const [availableRooms, setAvailableRooms] = useState<RoomInfo[]>([]);
  const [presetPrompts, setPresetPrompts] = useState<string[]>([]);
  const [account, setAccount] = useState<Account | null>(loadAccount);
  // Keep the latest account in a ref so socket actions always send the right id.
  const accountRef = useRef<Account | null>(account);
  accountRef.current = account;

  useEffect(() => {
    const socket = io(config.SERVER_URL || undefined, { withCredentials: true });
    socketRef.current = socket;

    socket.on('connect', () => setState((s) => ({ ...s, connected: true })));
    socket.on('disconnect', () => setState((s) => ({ ...s, connected: false })));

    // Durable account (badges + lifetime stats). Sent only to this client and
    // includes the secret restore code — persist it locally.
    socket.on('accountReady', (acct: Account) => {
      accountRef.current = acct;
      setAccount(acct);
      saveAccount(acct);
    });

    socket.on('roomJoined', (data: RoomState & { playerId: string }) => {
      const { playerId, ...room } = data;
      setState((s) => ({ ...s, phase: 'lobby', playerId, room, error: '' }));
    });

    socket.on('roomUpdate', (room: RoomState) => {
      setState((s) => ({ ...s, room, phase: room.phase === 'lobby' ? 'lobby' : s.phase }));
    });

    socket.on('promptPhase', (room: RoomState) => {
      setState((s) => ({ ...s, room, phase: 'promptSelect' }));
    });

    socket.on(
      'gameStarted',
      (data: { prompt: string; timeLimitSec: number; timeRemaining: number; wordLimit: number }) => {
        setState((s) => ({
          ...s,
          phase: 'writing',
          currentPrompt: data.prompt,
          wordLimit: data.wordLimit,
          timeRemaining: data.timeRemaining,
          totalSubmitted: 0,
          totalPlayers: s.room?.players.length ?? 0,
          hasSubmitted: false,
          results: [],
          nowJudging: null,
          judgingOrder: [],
          roundOver: false,
          gameOver: false,
        }));
      }
    );

    socket.on('timeUpdate', (data: { timeRemaining: number }) => {
      setState((s) => ({ ...s, timeRemaining: Math.max(0, data.timeRemaining) }));
    });

    socket.on('timeUp', () => {
      setState((s) => ({ ...s, timeRemaining: 0 }));
    });

    socket.on('storySubmitted', (data: { totalSubmitted: number; totalPlayers: number }) => {
      setState((s) => ({ ...s, totalSubmitted: data.totalSubmitted, totalPlayers: data.totalPlayers }));
    });

    socket.on(
      'judgingStarted',
      (data: { prompt: string; order: { playerId: string; name: string }[] }) => {
        setState((s) => ({
          ...s,
          phase: 'judging',
          currentPrompt: data.prompt,
          judgingOrder: data.order,
          results: [],
          nowJudging: null,
          roundOver: false,
          gameOver: false,
        }));
      }
    );

    socket.on('judgingPlayer', (data: { playerId: string; name: string; story: string }) => {
      setState((s) => ({ ...s, nowJudging: data }));
    });

    socket.on('judgeResult', (result: JudgeResult) => {
      setState((s) => ({ ...s, results: [...s.results, result] }));
    });

    socket.on(
      'roundComplete',
      (data: {
        results: JudgeResult[];
        players: RoomState['players'];
        roundNumber: number;
        totalRounds: number;
        gameOver: boolean;
      }) => {
        // Stay on the judging screen showing all verdicts; reveal the scoreboard
        // + host's Next Round / Return-to-Lobby button. Do NOT auto-advance.
        setState((s) => ({
          ...s,
          phase: 'judging',
          roundOver: true,
          results: data.results,
          nowJudging: null,
          roundNumber: data.roundNumber,
          totalRounds: data.totalRounds,
          gameOver: data.gameOver,
          room: s.room ? { ...s.room, players: data.players, phase: 'results' } : s.room,
        }));
      }
    );

    socket.on('returnedToLobby', (room: RoomState) => {
      setState((s) => ({
        ...s,
        phase: 'lobby',
        room,
        currentPrompt: '',
        results: [],
        nowJudging: null,
        hasSubmitted: false,
        roundOver: false,
        gameOver: false,
      }));
    });

    socket.on('error', (data: { message: string }) => {
      setState((s) => ({ ...s, error: data.message }));
    });

    return () => {
      socket.close();
    };
  }, []);

  // ---- REST helpers ----
  const fetchRooms = useCallback(async () => {
    try {
      const res = await fetch(`${config.SERVER_URL}/api/rooms`);
      setAvailableRooms(await res.json());
    } catch (e) {
      console.error('Failed to fetch rooms', e);
    }
  }, []);

  const fetchPrompts = useCallback(async () => {
    try {
      const res = await fetch(`${config.SERVER_URL}/api/prompts`);
      setPresetPrompts(await res.json());
    } catch (e) {
      console.error('Failed to fetch prompts', e);
    }
  }, []);

  // ---- actions ----
  const actions = {
    goToBrowser: () => {
      setState((s) => ({ ...s, phase: 'browser' }));
      fetchRooms();
    },
    goToLogin: () => setState((s) => ({ ...s, phase: 'login', error: '' })),
    clearError: () => setState((s) => ({ ...s, error: '' })),
    joinRoom: (playerName: string, roomCode?: string, isPublic = true) => {
      socketRef.current?.emit('joinRoom', {
        playerName,
        roomCode,
        isPublic,
        accountId: accountRef.current?.id,
      });
    },
    recoverAccount: (code: string) => {
      socketRef.current?.emit('recoverAccount', { code });
    },
    updateSettings: (partial: Partial<Settings>) => {
      socketRef.current?.emit('updateSettings', partial);
    },
    startGame: () => socketRef.current?.emit('startGame'),
    selectPrompt: (prompt: string) => socketRef.current?.emit('selectPrompt', { prompt }),
    submitStory: (story: string) => {
      setState((s) => ({ ...s, hasSubmitted: true }));
      socketRef.current?.emit('submitStory', { story });
    },
    nextRound: () => socketRef.current?.emit('nextRound'),
    returnToLobby: () => socketRef.current?.emit('returnToLobby'),
    fetchPrompts,
    fetchRooms,
  };

  return { state, account, availableRooms, presetPrompts, actions };
}

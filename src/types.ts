export type Phase =
  | 'login'
  | 'browser'
  | 'lobby'
  | 'promptSelect'
  | 'writing'
  | 'judging'
  | 'results';

export type PromptPicker = 'host' | 'rotating' | 'random';

export interface Badge {
  id: string;
  title: string;
  icon: string;
}

export interface Stats {
  wins: number;
  games: number;
  currentStreak: number;
  bestStreak: number;
}

export interface Account {
  id: string;
  code: string;
  name: string;
  badges: Badge[];
  stats: Stats;
}

export interface Player {
  id: string;
  name: string;
  score: number;
  badges: Badge[];
  stats?: Stats | null;
}

export interface Settings {
  promptPicker: PromptPicker;
  timeLimitSec: number;
  wordLimit: number;
  roundsPerGame: number;
  isPublic: boolean;
}

export interface RoomInfo {
  roomCode: string;
  playerCount: number;
  maxPlayers: number;
  phase: Phase;
}

export interface JudgeResult {
  playerId: string;
  name: string;
  story: string;
  survived: boolean;
  roleplay: string;
  reasoning: string;
  newBadges: Badge[];
}

export interface RoomState {
  roomCode: string;
  hostId: string | null;
  phase: Phase;
  settings: Settings;
  players: Player[];
  currentPickerId: string | null;
  currentPrompt: string;
  roundNumber: number;
}

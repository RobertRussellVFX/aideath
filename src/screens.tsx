import React, { useEffect, useMemo, useState } from 'react';
import type { Account, Badge, JudgeResult, Player, RoomInfo, RoomState, Settings, Stats } from './types';

// ---- shared bits -------------------------------------------------

export function formatTime(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// Monkey-at-the-wheel loading indicator (replaces the plain spinner).
export function MonkeyLoader({ size = 'large', label }: { size?: 'large' | 'small'; label?: string }) {
  return (
    <div className={`monkey-loader ${size}`}>
      <div className="monkey-frame">
        <img src="/monkey-loading.gif" alt="Loading…" className="monkey-gif" />
      </div>
      {label && <span className="monkey-label">{label}</span>}
    </div>
  );
}

function BadgeChips({ badges }: { badges: Badge[] }) {
  if (!badges?.length) return null;
  return (
    <span className="badge-chips">
      {badges.map((b) => (
        <span key={b.id} className="badge-chip" title={b.title}>
          <span className="badge-icon">{b.icon}</span>
          <span className="badge-title">{b.title}</span>
        </span>
      ))}
    </span>
  );
}

// Compact lifetime stats shown next to a player's name.
function StatChips({ stats }: { stats?: Stats | null }) {
  if (!stats || stats.games <= 0) return null;
  const hot = stats.currentStreak >= 3;
  return (
    <span className="stat-chips" title={`Best streak: ${stats.bestStreak}`}>
      <span className="stat-chip">🏆 {stats.wins}W</span>
      <span className="stat-chip muted">· {stats.games}G</span>
      {hot && <span className="stat-chip streak">🔥 {stats.currentStreak}</span>}
    </span>
  );
}

// A copyable restore code with a one-click copy button.
function RestoreCode({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked; the code is still visible to copy manually */
    }
  };
  return (
    <div className="restore-code">
      <span className="restore-label">{label}</span>
      <code className="restore-value">{code}</code>
      <button type="button" className="submit-button small ghost" onClick={copy}>
        {copied ? 'Copied!' : 'Copy'}
      </button>
    </div>
  );
}

export function Scoreboard({ players, playerId }: { players: Player[]; playerId: string }) {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return (
    <div className="scoreboard card">
      {sorted.map((p) => (
        <div key={p.id} className="scoreboard-player">
          <span className="scoreboard-name">
            {p.name}
            {p.id === playerId && <span className="you-tag"> (you)</span>}
            <StatChips stats={p.stats} />
          </span>
          <BadgeChips badges={p.badges} />
          <span className="scoreboard-score">{p.score}</span>
        </div>
      ))}
    </div>
  );
}

// ---- login -------------------------------------------------------

export function LoginScreen({
  account,
  onCreate,
  onJoin,
  onBrowse,
  onRecover,
}: {
  account: Account | null;
  onCreate: (name: string) => void;
  onJoin: (name: string, code: string) => void;
  onBrowse: (name: string) => void;
  onRecover: (code: string) => void;
}) {
  const [name, setName] = useState(account?.name ?? '');
  const [code, setCode] = useState('');
  const [showRecover, setShowRecover] = useState(false);
  const [restoreCode, setRestoreCode] = useState('');
  const canPlay = name.trim().length > 0;

  // After a successful restore, adopt the recovered account's name.
  useEffect(() => {
    if (account?.name) setName((n) => (n.trim() ? n : account.name));
  }, [account?.name]);

  return (
    <div className="card setup-card">
      <h2>Join AIDeath</h2>

      {account && (
        <div className="account-banner">
          <p className="muted">
            Welcome back, <strong>{account.name}</strong>. Your badges and stats are saved.
          </p>
          <RestoreCode code={account.code} label="Your restore code" />
          <p className="hint muted">Save this to play as you on another device.</p>
        </div>
      )}

      <input
        className="text-input"
        placeholder="Enter your name"
        value={name}
        maxLength={20}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && canPlay && onCreate(name.trim())}
      />
      <div className="room-options">
        <button className="submit-button" disabled={!canPlay} onClick={() => onCreate(name.trim())}>
          Create New Room
        </button>
        <button className="submit-button ghost" disabled={!canPlay} onClick={() => onBrowse(name.trim())}>
          Browse Rooms
        </button>
        <div className="join-room-section">
          <input
            className="text-input"
            placeholder="Room code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === 'Enter' && canPlay && code.trim() && onJoin(name.trim(), code.trim())}
          />
          <button
            className="submit-button"
            disabled={!canPlay || !code.trim()}
            onClick={() => onJoin(name.trim(), code.trim())}
          >
            Join
          </button>
        </div>
      </div>

      <div className="recover-section">
        <button type="button" className="link-button" onClick={() => setShowRecover((v) => !v)}>
          Have a restore code?
        </button>
        {showRecover && (
          <div className="join-room-section">
            <input
              className="text-input"
              placeholder="ABCD-2345-EFGH"
              value={restoreCode}
              onChange={(e) => setRestoreCode(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === 'Enter' && restoreCode.trim() && onRecover(restoreCode.trim())}
            />
            <button
              className="submit-button"
              disabled={!restoreCode.trim()}
              onClick={() => onRecover(restoreCode.trim())}
            >
              Restore
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ---- room browser ------------------------------------------------

export function BrowserScreen({
  rooms,
  onJoin,
  onRefresh,
  onBack,
}: {
  rooms: RoomInfo[];
  onJoin: (code: string) => void;
  onRefresh: () => void;
  onBack: () => void;
}) {
  return (
    <div className="card setup-card">
      <h2>Open Rooms</h2>
      <button className="submit-button small ghost" onClick={onBack}>
        ← Back
      </button>
      <div className="room-list">
        {rooms.length === 0 ? (
          <p className="muted">No open rooms. Create your own!</p>
        ) : (
          rooms.map((room) => (
            <div key={room.roomCode} className="room-item" onClick={() => onJoin(room.roomCode)}>
              <span className="room-code">{room.roomCode}</span>
              <span className="muted">
                {room.playerCount}/{room.maxPlayers} players
              </span>
            </div>
          ))
        )}
      </div>
      <button className="submit-button" onClick={onRefresh}>
        Refresh
      </button>
    </div>
  );
}

// ---- lobby -------------------------------------------------------

const PICKER_LABELS: Record<Settings['promptPicker'], string> = {
  rotating: 'Rotating each round',
  host: 'Host only',
  random: 'Random player',
};

export function LobbyScreen({
  room,
  playerId,
  account,
  onUpdateSettings,
  onStart,
}: {
  room: RoomState;
  playerId: string;
  account: Account | null;
  onUpdateSettings: (partial: Partial<Settings>) => void;
  onStart: () => void;
}) {
  const isHost = room.hostId === playerId;
  const canStart = room.players.length >= 2;

  return (
    <div className="card setup-card">
      <h2>Lobby</h2>
      <div className="room-info">
        <h3>
          Room Code: <span className="room-code">{room.roomCode}</span>
        </h3>
        <p className="muted">Share this code with your friends!</p>
      </div>

      <div className="lobby-players">
        <h4>Players ({room.players.length})</h4>
        {room.players.map((p) => (
          <div key={p.id} className="lobby-player">
            <span>
              {p.id === room.hostId && <span title="Host">👑 </span>}
              {p.name}
              {p.id === playerId && <span className="you-tag"> (you)</span>}
              <StatChips stats={p.stats} />
            </span>
            <BadgeChips badges={p.badges} />
          </div>
        ))}
      </div>

      {account && (
        <div className="account-banner">
          <RestoreCode code={account.code} label="Your restore code" />
          <p className="hint muted">Save this to keep your badges on another device.</p>
        </div>
      )}

      <div className="game-settings">
        <h4>Settings {!isHost && <span className="muted">(host controls these)</span>}</h4>

        <div className="setting-group">
          <label>Who picks the prompt?</label>
          <select
            className="select-input"
            value={room.settings.promptPicker}
            disabled={!isHost}
            onChange={(e) => onUpdateSettings({ promptPicker: e.target.value as Settings['promptPicker'] })}
          >
            <option value="rotating">Rotating each round</option>
            <option value="host">Host only</option>
            <option value="random">Random player</option>
          </select>
        </div>

        <div className="setting-group">
          <label>Time limit</label>
          <select
            className="select-input"
            value={room.settings.timeLimitSec}
            disabled={!isHost}
            onChange={(e) => onUpdateSettings({ timeLimitSec: Number(e.target.value) })}
          >
            <option value={30}>30 seconds</option>
            <option value={60}>1 minute</option>
            <option value={120}>2 minutes</option>
            <option value={180}>3 minutes</option>
            <option value={300}>5 minutes</option>
          </select>
        </div>

        <div className="setting-group">
          <label>Word limit</label>
          <select
            className="select-input"
            value={room.settings.wordLimit}
            disabled={!isHost}
            onChange={(e) => onUpdateSettings({ wordLimit: Number(e.target.value) })}
          >
            <option value={30}>30 words</option>
            <option value={50}>50 words</option>
            <option value={100}>100 words</option>
            <option value={200}>200 words</option>
          </select>
        </div>

        <div className="setting-group">
          <label>Rounds per game</label>
          <select
            className="select-input"
            value={room.settings.roundsPerGame}
            disabled={!isHost}
            onChange={(e) => onUpdateSettings({ roundsPerGame: Number(e.target.value) })}
          >
            <option value={1}>1 round</option>
            <option value={3}>3 rounds</option>
            <option value={5}>5 rounds</option>
          </select>
        </div>

        <div className="setting-group">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={room.settings.isPublic}
              disabled={!isHost}
              onChange={(e) => onUpdateSettings({ isPublic: e.target.checked })}
            />
            Listed in the public room browser
          </label>
        </div>
      </div>

      <p className="muted">Prompt picker: {PICKER_LABELS[room.settings.promptPicker]}</p>

      {isHost ? (
        <button className="submit-button" disabled={!canStart} onClick={onStart}>
          {canStart ? 'Start Game' : 'Need 2+ players'}
        </button>
      ) : (
        <p className="waiting-message">Waiting for the host to start…</p>
      )}
    </div>
  );
}

// ---- prompt selection -------------------------------------------

export function PromptSelectScreen({
  room,
  playerId,
  presetPrompts,
  onSelect,
}: {
  room: RoomState;
  playerId: string;
  presetPrompts: string[];
  onSelect: (prompt: string) => void;
}) {
  const isPicker = room.currentPickerId === playerId;
  const picker = room.players.find((p) => p.id === room.currentPickerId);
  const [mode, setMode] = useState<'preset' | 'custom'>('preset');
  const [preset, setPreset] = useState('');
  const [custom, setCustom] = useState('');

  if (!isPicker) {
    return (
      <div className="card setup-card center">
        <h2>Round {room.roundNumber}</h2>
        <MonkeyLoader />
        <p className="waiting-message">
          {picker ? <strong>{picker.name}</strong> : 'Someone'} is choosing the scenario…
        </p>
      </div>
    );
  }

  const chosen = mode === 'preset' ? preset : custom.trim();

  return (
    <div className="card setup-card">
      <h2>You're picking the prompt!</h2>
      <div className="toggle-row">
        <button
          className={`toggle-btn ${mode === 'preset' ? 'active' : ''}`}
          onClick={() => setMode('preset')}
        >
          Preset list
        </button>
        <button
          className={`toggle-btn ${mode === 'custom' ? 'active' : ''}`}
          onClick={() => setMode('custom')}
        >
          Write your own
        </button>
      </div>

      {mode === 'preset' ? (
        <div className="setting-group">
          <label>Choose a scenario</label>
          <select className="select-input" value={preset} onChange={(e) => setPreset(e.target.value)}>
            <option value="">— Select a scenario —</option>
            {presetPrompts.map((p, i) => (
              <option key={i} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="setting-group">
          <label>Write a scenario</label>
          <textarea
            className="story-textarea small"
            placeholder="You are a gladiator in the colosseum. A lion approaches you. What do you do?"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
          />
        </div>
      )}

      <button className="submit-button" disabled={!chosen} onClick={() => onSelect(chosen)}>
        Lock In Scenario
      </button>
    </div>
  );
}

// ---- writing -----------------------------------------------------

export function WritingScreen({
  prompt,
  wordLimit,
  timeRemaining,
  totalSubmitted,
  totalPlayers,
  hasSubmitted,
  onSubmit,
}: {
  prompt: string;
  wordLimit: number;
  timeRemaining: number;
  totalSubmitted: number;
  totalPlayers: number;
  hasSubmitted: boolean;
  onSubmit: (story: string) => void;
}) {
  const [story, setStory] = useState('');
  const wordCount = useMemo(() => story.trim().split(/\s+/).filter(Boolean).length, [story]);
  const overLimit = wordCount > wordLimit;
  const timeUp = timeRemaining <= 0;

  return (
    <>
      <div className={`timer-card card ${timeRemaining <= 15 ? 'urgent' : ''}`}>
        <h3>
          Time: <span className={timeRemaining <= 15 ? 'timer-warning' : 'timer-normal'}>{formatTime(timeRemaining)}</span>
        </h3>
      </div>

      <div className="card prompt-card">
        <h2>THE SCENARIO</h2>
        <p className="prompt-text">{prompt}</p>
      </div>

      {totalSubmitted > 0 && (
        <div className="card status-card">
          <p>
            Submitted: {totalSubmitted}/{totalPlayers}
          </p>
        </div>
      )}

      {hasSubmitted ? (
        <div className="card status-card">
          <p>Your fate is sealed. Waiting for the others…</p>
        </div>
      ) : (
        <div className="story-form card">
          <h3>How do you survive?</h3>
          <textarea
            className="story-textarea"
            placeholder="Describe exactly what you do…"
            value={story}
            disabled={timeUp}
            onChange={(e) => setStory(e.target.value)}
          />
          <div className={`word-counter ${overLimit ? 'over' : ''}`}>
            {wordCount}/{wordLimit} words {overLimit && '— over the limit, extra words will be cut'}
          </div>
          <button
            className="submit-button"
            disabled={!story.trim() || timeUp}
            onClick={() => onSubmit(story.trim())}
          >
            Submit
          </button>
        </div>
      )}
    </>
  );
}

// ---- judging (dramatic reveal) -----------------------------------

export function JudgingScreen({
  prompt,
  order,
  nowJudging,
  results,
  roundOver,
  players,
  playerId,
  isHost,
  roundNumber,
  totalRounds,
  gameOver,
  onNextRound,
  onReturn,
}: {
  prompt: string;
  order: { playerId: string; name: string }[];
  nowJudging: { playerId: string; name: string; story: string } | null;
  results: JudgeResult[];
  roundOver: boolean;
  players: Player[];
  playerId: string;
  isHost: boolean;
  roundNumber: number;
  totalRounds: number;
  gameOver: boolean;
  onNextRound: () => void;
  onReturn: () => void;
}) {
  const resultById = useMemo(() => {
    const map: Record<string, JudgeResult> = {};
    results.forEach((r) => (map[r.playerId] = r));
    return map;
  }, [results]);

  return (
    <>
      <div className="card prompt-card">
        <h2>THE SCENARIO</h2>
        <p className="prompt-text">{prompt}</p>
      </div>

      <div className="judging-list">
        {order.map((entry) => {
          const result = resultById[entry.playerId];
          const isActive = !result && nowJudging?.playerId === entry.playerId;
          const isPending = !result && !isActive;

          if (result) {
            return (
              <div key={entry.playerId} className={`card verdict-card ${result.survived ? 'survived' : 'died'}`}>
                <div className="verdict-head">
                  <h3>{result.name}</h3>
                  <span className="verdict-stamp">{result.survived ? '👑 SURVIVED' : '💀 DIED'}</span>
                </div>
                <p className="roleplay">{result.roleplay}</p>
                {result.reasoning && <p className="reasoning muted">{result.reasoning}</p>}
                {result.newBadges?.length > 0 && (
                  <div className="badge-toast">
                    {result.newBadges.map((b) => (
                      <span key={b.id} className="badge-chip earned">
                        {b.icon} New badge: {b.title}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          }

          if (isActive) {
            return (
              <div key={entry.playerId} className="card verdict-card active">
                <div className="verdict-head">
                  <h3>{nowJudging!.name}</h3>
                  <span className="muted">on trial…</span>
                </div>
                <p className="roleplay">“{nowJudging!.story || '(said nothing)'}”</p>
                <div className="loading-inline">
                  <MonkeyLoader size="small" />
                  <span>The AI is deciding their fate…</span>
                </div>
              </div>
            );
          }

          return (
            <div key={entry.playerId} className="card verdict-card pending">
              <div className="verdict-head">
                <h3>{entry.name}</h3>
                <span className="muted">awaiting judgement</span>
              </div>
            </div>
          );
        })}
      </div>

      {roundOver && (
        <div className="round-summary">
          {gameOver ? (
            <>
              <h2>Game Over</h2>
              {(() => {
                const winner = [...players].sort((a, b) => b.score - a.score)[0];
                return winner ? (
                  <p className="winner-line">
                    🏆 <strong>{winner.name}</strong> wins with {winner.score}{' '}
                    {winner.score === 1 ? 'point' : 'points'}!
                  </p>
                ) : null;
              })()}
            </>
          ) : (
            <h2>
              Round {roundNumber} of {totalRounds}
            </h2>
          )}

          <Scoreboard players={players} playerId={playerId} />

          {gameOver ? (
            isHost ? (
              <button className="submit-button" onClick={onReturn}>
                Return to Lobby
              </button>
            ) : (
              <p className="waiting-message">Waiting for the host to return to the lobby…</p>
            )
          ) : isHost ? (
            <button className="submit-button" onClick={onNextRound}>
              Next Round
            </button>
          ) : (
            <p className="waiting-message">Waiting for the host to start the next round…</p>
          )}
        </div>
      )}
    </>
  );
}

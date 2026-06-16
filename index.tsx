import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { useGame } from './src/useGame';
import {
  BrowserScreen,
  JudgingScreen,
  LobbyScreen,
  LoginScreen,
  PromptSelectScreen,
  Scoreboard,
  WritingScreen,
} from './src/screens';

const App = () => {
  const { state, account, availableRooms, presetPrompts, actions } = useGame();

  // Preset prompts are needed once a game starts; fetch them up front.
  useEffect(() => {
    actions.fetchPrompts();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const { room, playerId, phase } = state;
  const isHost = !!room && room.hostId === playerId;
  const showScoreboard = room && ['promptSelect', 'writing'].includes(phase);

  const renderPhase = () => {
    switch (phase) {
      case 'login':
        return (
          <LoginScreen
            account={account}
            onCreate={(name) => actions.joinRoom(name)}
            onJoin={(name, code) => actions.joinRoom(name, code)}
            onBrowse={(name) => {
              // remember name by creating intent; browser join uses same name
              (window as any).__aideathName = name;
              actions.goToBrowser();
            }}
            onRecover={(code) => actions.recoverAccount(code)}
          />
        );
      case 'browser':
        return (
          <BrowserScreen
            rooms={availableRooms}
            onJoin={(code) => actions.joinRoom((window as any).__aideathName || 'Player', code)}
            onRefresh={actions.fetchRooms}
            onBack={actions.goToLogin}
          />
        );
      case 'lobby':
        return room ? (
          <LobbyScreen
            room={room}
            playerId={playerId}
            account={account}
            onUpdateSettings={actions.updateSettings}
            onStart={actions.startGame}
          />
        ) : null;
      case 'promptSelect':
        return room ? (
          <PromptSelectScreen
            room={room}
            playerId={playerId}
            presetPrompts={presetPrompts}
            onSelect={actions.selectPrompt}
          />
        ) : null;
      case 'writing':
        return (
          <WritingScreen
            prompt={state.currentPrompt}
            wordLimit={state.wordLimit}
            timeRemaining={state.timeRemaining}
            totalSubmitted={state.totalSubmitted}
            totalPlayers={state.totalPlayers}
            hasSubmitted={state.hasSubmitted}
            onSubmit={actions.submitStory}
          />
        );
      case 'judging':
        return (
          <JudgingScreen
            prompt={state.currentPrompt}
            order={state.judgingOrder}
            nowJudging={state.nowJudging}
            results={state.results}
            roundOver={state.roundOver}
            players={room?.players ?? []}
            playerId={playerId}
            isHost={isHost}
            roundNumber={state.roundNumber}
            totalRounds={state.totalRounds}
            gameOver={state.gameOver}
            onNextRound={actions.nextRound}
            onReturn={actions.returnToLobby}
          />
        );
      default:
        return null;
    }
  };

  return (
    <div className="container">
      <h1>AIDeath</h1>

      {!state.connected && phase === 'login' && (
        <div className="connection-banner">Connecting to server…</div>
      )}

      {state.error && (
        <div className="error-container card">
          <p className="error-text">{state.error}</p>
          <button className="submit-button small" onClick={actions.clearError}>
            Dismiss
          </button>
        </div>
      )}

      {showScoreboard && room && <Scoreboard players={room.players} playerId={playerId} />}

      {renderPhase()}
    </div>
  );
};

const root = ReactDOM.createRoot(document.getElementById('root')!);
root.render(<App />);

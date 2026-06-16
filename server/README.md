# Dead by AI - Multiplayer Server

This is the backend server for the Dead by AI multiplayer game. It handles real-time communication between players, game state management, and AI judging.

## Setup

1. **Install dependencies:**
   ```bash
   cd server
   npm install
   ```

2. **Configure environment variables:**
   Copy your Gemini API key from your frontend `.env.local` file to `server/.env`:
   ```
   GEMINI_API_KEY=your_actual_api_key_here
   ```

3. **Start the server:**
   ```bash
   npm run dev
   ```

The server will run on `http://localhost:3001`

## Socket.io Events

### Client → Server Events

- **`joinRoom`** - Join or create a game room
  ```js
  socket.emit('joinRoom', { playerName: 'Player1', roomCode: 'ABC123' })
  ```

- **`startGame`** - Start the game (requires 2 players)
  ```js
  socket.emit('startGame')
  ```

- **`submitStory`** - Submit your survival story
  ```js
  socket.emit('submitStory', { story: 'I hide behind a rock...' })
  ```

- **`judgeStories`** - Trigger AI judging (when all stories submitted)
  ```js
  socket.emit('judgeStories')
  ```

- **`nextRound`** - Start the next round
  ```js
  socket.emit('nextRound')
  ```

### Server → Client Events

- **`roomJoined`** - Successfully joined a room
- **`playerJoined`** - Another player joined your room
- **`gameStarted`** - Game has started with a new prompt
- **`storySubmitted`** - A player submitted their story
- **`allStoriesSubmitted`** - All players have submitted, ready for judging
- **`judgingStarted`** - AI is judging the stories
- **`roundResults`** - Round results with survival outcomes
- **`playerLeft`** - A player disconnected
- **`error`** - Error message

## Game Flow

1. Players join a room using a 6-character room code
2. When 2 players are in the room, either can start the game
3. Server sends a random survival prompt to both players
4. Players submit their survival stories
5. When both stories are submitted, either player can trigger AI judging
6. AI evaluates stories and determines who survives
7. Players can start the next round

## Features

- ✅ Real-time multiplayer communication
- ✅ Room-based matchmaking with shareable codes
- ✅ Server-side game state management
- ✅ Secure AI API calls (API key hidden from frontend)
- ✅ Automatic room cleanup when players disconnect
- ✅ Score tracking across rounds

## Next Steps

- [ ] Add user authentication with JWT
- [ ] Add database persistence for user accounts and game history
- [ ] Add spectator mode
- [ ] Add support for more than 2 players
- [ ] Add reconnection handling for dropped connections 
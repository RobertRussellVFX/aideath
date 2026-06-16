import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import attachSocketHandlers from './sockets.js';
import createApiRouter from './routes/api.js';
import { checkModel } from './aiService.js';
import accountStore from './accountStore.js';

dotenv.config();

// Load persisted accounts (badges + lifetime stats) before serving traffic.
await accountStore.init();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === 'production';

const app = express();
const server = createServer(app);

// In dev, the Vite dev server (5173) is a separate origin; allow it plus any
// configured frontend URL. In prod the client is served from this same origin
// (and behind a tunnel), so allow all — there is no cross-origin concern.
const devOrigins = ['http://localhost:5173', process.env.FRONTEND_URL].filter(Boolean);
const corsOrigin = isProd ? true : devOrigins;

const io = new Server(server, {
  cors: { origin: corsOrigin, methods: ['GET', 'POST'], credentials: true },
});

app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json());

// Shared in-memory game state.
const gameRooms = new Map();
const playerConnections = new Map(); // socketId -> playerId

app.use('/api', createApiRouter(gameRooms));
attachSocketHandlers(io, gameRooms, playerConnections);

// Health check — also reports whether the local model is reachable.
app.get('/health', async (req, res) => {
  const model = await checkModel();
  res.json({ status: 'OK', model, timestamp: new Date().toISOString() });
});

// Serve the built client (single-origin deploy behind one tunnel).
const clientDist = process.env.CLIENT_DIST || path.resolve(__dirname, '..', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path === '/health') return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
  console.log(`Serving client from ${clientDist}`);
}

const PORT = process.env.PORT || 3001;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`AIDeath server running on port ${PORT}`);
  console.log(`Local:   http://localhost:${PORT}`);
  console.log(`Network: http://<your-lan-ip>:${PORT}`);
});

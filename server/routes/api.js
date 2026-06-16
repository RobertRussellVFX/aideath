// Express router for AIDeath REST endpoints (rooms + prompts).
import { Router } from 'express';
import { PRESET_PROMPTS, MAX_PLAYERS } from '../gameRoom.js';

export default function createApiRouter(gameRooms) {
  const router = Router();

  // Public rooms still in the lobby and not full.
  router.get('/rooms', (req, res) => {
    const publicRooms = Array.from(gameRooms.values())
      .filter((room) => room.settings.isPublic && room.phase === 'lobby' && room.players.length < MAX_PLAYERS)
      .map((room) => room.getRoomInfo())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 20);
    res.json(publicRooms);
  });

  // Preset scenario prompts.
  router.get('/prompts', (req, res) => {
    res.json(PRESET_PROMPTS);
  });

  return router;
}

// --------------------------------------------------
// Account store — durable player identity + progress
// --------------------------------------------------
// Persists accounts to a JSON file (server/data/accounts.json) so badges and
// lifetime stats survive across sessions and server restarts. Matches the rest
// of the app's no-database, in-memory design: everything lives in memory and is
// flushed to one file with a debounced, atomic write.
//
// An account is the durable identity; an in-room `player` is a per-game view
// seeded from it. Auth is a bearer model — the client stores the account `id`
// (and the human-friendly `code`) and sends `id` on join. The secret `code` is
// for display + cross-device recovery only and is NEVER broadcast to others.
// --------------------------------------------------

import { randomUUID, randomInt } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'accounts.json');
const TMP_FILE = `${DATA_FILE}.tmp`;
const SAVE_DEBOUNCE_MS = 1000;

// Restore-code alphabet: uppercase, no ambiguous characters (no O/0, I/1).
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const accountsById = new Map();
const idByCode = new Map();
let saveTimer = null;
let loaded = false;

function newStats() {
  return { wins: 0, games: 0, currentStreak: 0, bestStreak: 0 };
}

function randomCode() {
  // Three groups of four, e.g. "ABCD-2345-EFGH".
  const group = () =>
    Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  return `${group()}-${group()}-${group()}`;
}

function uniqueCode() {
  let code = randomCode();
  while (idByCode.has(code)) code = randomCode();
  return code;
}

/** Load the JSON file into memory. Safe to call once at boot. */
export async function init() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    const list = JSON.parse(raw);
    for (const acct of Array.isArray(list) ? list : []) {
      if (!acct?.id || !acct?.code) continue;
      // Backfill any missing fields so older files keep working.
      acct.badges = Array.isArray(acct.badges) ? acct.badges : [];
      acct.stats = { ...newStats(), ...(acct.stats || {}) };
      accountsById.set(acct.id, acct);
      idByCode.set(acct.code, acct.id);
    }
    console.log(`[AIDeath] Loaded ${accountsById.size} account(s) from disk.`);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('[AIDeath] Failed to read accounts file:', err.message);
    }
    // No file yet — start empty; it'll be created on first save.
  }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flush().catch((err) => console.error('[AIDeath] Account save failed:', err.message));
  }, SAVE_DEBOUNCE_MS);
}

/** Write all accounts to disk atomically (temp file + rename). */
export async function flush() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const data = JSON.stringify([...accountsById.values()], null, 2);
  await fs.writeFile(TMP_FILE, data, 'utf8');
  await fs.rename(TMP_FILE, DATA_FILE);
}

/** Create a brand-new account with a unique restore code. */
export function createAccount(name) {
  const id = randomUUID();
  const code = uniqueCode();
  const now = new Date().toISOString();
  const account = {
    id,
    code,
    name: (name || 'Player').trim().slice(0, 20) || 'Player',
    badges: [],
    stats: newStats(),
    createdAt: now,
    lastSeenAt: now,
  };
  accountsById.set(id, account);
  idByCode.set(code, id);
  scheduleSave();
  return account;
}

export function getById(id) {
  return id ? accountsById.get(id) || null : null;
}

export function getByCode(code) {
  if (!code) return null;
  const id = idByCode.get(String(code).trim().toUpperCase());
  return id ? accountsById.get(id) || null : null;
}

/** Update the display name (latest join wins). */
export function touchName(id, name) {
  const acct = accountsById.get(id);
  if (!acct) return;
  const trimmed = (name || '').trim().slice(0, 20);
  if (trimmed) acct.name = trimmed;
  acct.lastSeenAt = new Date().toISOString();
  scheduleSave();
}

/** Merge newly-earned badges into an account, deduping by badge id. */
export function addBadges(id, badges) {
  const acct = accountsById.get(id);
  if (!acct || !badges?.length) return;
  for (const badge of badges) {
    if (!badge?.id) continue;
    if (!acct.badges.some((b) => b.id === badge.id)) acct.badges.push(badge);
  }
  scheduleSave();
}

/** Record one round's outcome for an account and update streaks. */
export function recordRound(id, survived) {
  const acct = accountsById.get(id);
  if (!acct) return;
  acct.stats.games += 1;
  if (survived) {
    acct.stats.wins += 1;
    acct.stats.currentStreak += 1;
    if (acct.stats.currentStreak > acct.stats.bestStreak) {
      acct.stats.bestStreak = acct.stats.currentStreak;
    }
  } else {
    acct.stats.currentStreak = 0;
  }
  acct.lastSeenAt = new Date().toISOString();
  scheduleSave();
}

/** Public view for the owner: includes the code so the client can store it. */
export function serializeForOwner(acct) {
  if (!acct) return null;
  return {
    id: acct.id,
    code: acct.code,
    name: acct.name,
    badges: acct.badges,
    stats: acct.stats,
  };
}

export default {
  init,
  flush,
  createAccount,
  getById,
  getByCode,
  touchName,
  addBadges,
  recordRound,
  serializeForOwner,
};

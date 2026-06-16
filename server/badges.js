// --------------------------------------------------
// Hybrid badge engine
// --------------------------------------------------
// Two sources of badges, both accumulated across the lifetime of a lobby:
//   1. Keyword/theme rules (deterministic) — fires when a player's running
//      keyword count crosses a threshold, or a single response is extreme.
//   2. AI-suggested flair — the judge can suggest a custom title; we award it
//      once a player has racked up enough suggestions so one-offs don't stick.
//
// A "badge" looks like: { id, title, icon }. Each is awarded at most once.
// --------------------------------------------------

const KEYWORD_BADGES = [
  { id: 'poop', title: 'Poop Master 3000', icon: '💩', threshold: 4, words: ['poop', 'poo', 'fart', 'butt', 'toilet', 'crap', 'turd', 'diarrhea', 'stinky'] },
  { id: 'violence', title: 'Berserker', icon: '🪓', threshold: 6, words: ['kill', 'stab', 'punch', 'blood', 'smash', 'destroy', 'slaughter', 'axe', 'sword', 'gun', 'shoot', 'explode', 'bomb', 'decapitate'] },
  { id: 'romance', title: 'Hopeless Romantic', icon: '💘', threshold: 4, words: ['love', 'kiss', 'heart', 'romance', 'darling', 'cuddle', 'sweetheart', 'flirt'] },
  { id: 'food', title: 'Snack Lord', icon: '🍔', threshold: 5, words: ['eat', 'food', 'pizza', 'burger', 'cheese', 'hungry', 'snack', 'taco', 'sandwich', 'bacon', 'nacho'] },
  { id: 'cosmic', title: 'Cosmic Wanderer', icon: '🚀', threshold: 4, words: ['space', 'galaxy', 'star', 'rocket', 'alien', 'planet', 'moon', 'cosmic', 'asteroid'] },
  { id: 'coward', title: 'Sir Runs-a-Lot', icon: '🏃', threshold: 5, words: ['run', 'flee', 'hide', 'escape', 'coward', 'scream', 'panic', 'cry'] },
  { id: 'magic', title: 'Hedge Wizard', icon: '🪄', threshold: 4, words: ['magic', 'spell', 'wizard', 'potion', 'wand', 'enchant', 'curse', 'summon'] },
];

const VERBOSE_BADGE = { id: 'bard', title: 'The Bard', icon: '📜' };
const LACONIC_BADGE = { id: 'laconic', title: 'Master of Few Words', icon: '🤏' };
const AI_BADGE_THRESHOLD = 2; // suggestions needed before an AI flair badge sticks

// Length badges accumulate like the keyword ones (instead of firing on a single
// response) so they feel earned, not spammy.
const LONG_RESPONSE_WORDS = 90;
const SHORT_RESPONSE_WORDS = 4;
const LENGTH_BADGE_THRESHOLD = 3; // qualifying responses needed

function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Ensure the per-player stat containers exist. Safe to call repeatedly.
 */
export function initPlayerStats(player) {
  if (!player.badges) player.badges = [];
  if (!player.wordStats) {
    player.wordStats = { keywordCounts: {}, responses: 0, totalWords: 0, shortResponses: 0, longResponses: 0 };
  }
  if (player.wordStats.shortResponses == null) player.wordStats.shortResponses = 0;
  if (player.wordStats.longResponses == null) player.wordStats.longResponses = 0;
  if (!player.aiSuggestions) player.aiSuggestions = [];
}

function hasBadge(player, id) {
  return player.badges.some((b) => b.id === id);
}

function award(player, badge, earned) {
  if (hasBadge(player, badge.id)) return;
  player.badges.push(badge);
  earned.push(badge);
}

/**
 * Record one written response for a player and award any newly-earned
 * keyword/length badges. Returns the array of badges earned on this call.
 */
export function recordResponse(player, story) {
  initPlayerStats(player);
  const earned = [];
  const tokens = tokenize(story);

  player.wordStats.responses += 1;
  player.wordStats.totalWords += tokens.length;

  const counts = player.wordStats.keywordCounts;
  for (const rule of KEYWORD_BADGES) {
    const hits = tokens.filter((t) => rule.words.includes(t)).length;
    if (hits > 0) counts[rule.id] = (counts[rule.id] || 0) + hits;
    if ((counts[rule.id] || 0) >= rule.threshold) {
      award(player, { id: rule.id, title: rule.title, icon: rule.icon }, earned);
    }
  }

  // Length-based flair: accumulate across responses so a single short/long
  // answer doesn't instantly grant a badge.
  if (tokens.length >= LONG_RESPONSE_WORDS) {
    player.wordStats.longResponses += 1;
    if (player.wordStats.longResponses >= LENGTH_BADGE_THRESHOLD) award(player, VERBOSE_BADGE, earned);
  }
  if (tokens.length > 0 && tokens.length <= SHORT_RESPONSE_WORDS) {
    player.wordStats.shortResponses += 1;
    if (player.wordStats.shortResponses >= LENGTH_BADGE_THRESHOLD) award(player, LACONIC_BADGE, earned);
  }

  return earned;
}

/**
 * Record an AI-suggested badge title. Returns any badge earned (once the
 * player has accumulated enough suggestions). The most recent suggestion wins.
 */
export function recordAiSuggestion(player, suggestion) {
  initPlayerStats(player);
  const earned = [];
  if (!suggestion) return earned;

  player.aiSuggestions.push(suggestion);
  if (player.aiSuggestions.length >= AI_BADGE_THRESHOLD && !hasBadge(player, 'ai-flair')) {
    award(player, { id: 'ai-flair', title: suggestion, icon: '🤖' }, earned);
  }
  return earned;
}

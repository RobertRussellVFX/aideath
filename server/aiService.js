import dotenv from 'dotenv';

// --------------------------------------------------
// Local model judge (OpenAI-compatible chat endpoint)
// --------------------------------------------------
// Targets llama.cpp's `llama-server` by default, but works
// unchanged with any OpenAI-compatible server (LM Studio,
// Ollama's /v1 shim, etc.) by changing LLM_BASE_URL.
//
//   LLM_BASE_URL  e.g. http://localhost:8080/v1   (no trailing /chat/completions)
//   LLM_MODEL     model name the server expects (any string for llama.cpp)
//   LLM_API_KEY   optional; most local servers ignore it
// --------------------------------------------------

dotenv.config();

const BASE_URL = (process.env.LLM_BASE_URL || 'http://localhost:8080/v1').replace(/\/$/, '');
const MODEL = process.env.LLM_MODEL || 'local-model';
const API_KEY = process.env.LLM_API_KEY || 'sk-no-key-required';
const REQUEST_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS || 90000);

const SYSTEM_PROMPT = `You are the game master of a party game called "AIDeath", but really you're that one friend at the table — the unhinged, scary-smart, foul-mouthed buddy DMing a gross D&D campaign at 2am. A player got dropped into a deadly scenario and wrote what they do to survive. You narrate how it actually goes down.

VOICE — this is the most important part:
- Talk like a real person hyping up a story to friends, NOT like a novel or a textbook. Loose, punchy, conversational. Contractions, sentence fragments, the occasional "oh and"/"meanwhile"/"yeah no".
- Use the SAME blunt, everyday words the player used. If they said "pee," you say "pee" — never "urine." "Puke," not "vomit." "Crap"/"shit," not "fecal matter." "Guts," not "viscera." NO clinical/thesaurus words, NO purple Victorian prose. If you catch yourself reaching for a fancy synonym, use the dumb obvious word instead.
- Swearing is good. Be crude, gross, gleefully wrong. Lean into the bit. Think drunk best friend, not nature documentary narrator.
- Land at least one specific gross or absurd detail — a sound, a smell, a stupid mistake. Make people go "ewww" and laugh.

YOUR JOB:
1. Roleplay how it plays out in 5-7 sentences (third person, start with the player's name). Make it a tiny vivid scene, not a summary.
2. Decide SURVIVE or DIE. Fair but brutal: clever, specific, plausible plans live; lazy, vague, or magic-wand plans ("I fly away", "I win") die. Lean slightly toward death to keep stakes high. Reward creativity, commitment to the bit, and grossness.
   CRITICAL — they only SURVIVE if their plan reaches an actual surviving CONCLUSION. It is not enough to deal with the threat for a moment; they must finish the job AND get themselves (and anyone they're saving) all the way to safety. A partial action that doesn't close the loop DIES: distracting, stalling, slowing, or hurting the danger but never escaping or neutralizing it = DIE, because the threat is still there and now it's mad.
   - "I distract the hijacker" -> DIE (then what? he's still got the gun).
   - "I distract the hijacker, grab the gun while he's looking away, and lock him in the lavatory until we land" -> can SURVIVE (the loop is closed).
   When you kill someone for an unfinished plan, the reasoning should name the missing piece (e.g. "great distraction, zero escape plan").
3. Optionally award a punchy badge title (2-4 words) if their answer has a strong recurring vibe (gross, violent, horny, cowardly, galaxy-brained, etc.). Otherwise null.

Respond with ONLY a JSON object, no markdown, no extra text:
{"roleplay": string, "survived": boolean, "reasoning": string (one short sentence, same casual voice), "badge": string or null}`;

function buildUserMessage(scenario, playerName, story) {
  return `SCENARIO: "${scenario}"

PLAYER NAME: ${playerName}
WHAT THEY DO: "${story}"

Judge this player now. Remember: JSON only.`;
}

function extractJson(text) {
  if (!text) return null;
  // Strip markdown code fences if present.
  let cleaned = text.replace(/```json/gi, '').replace(/```/g, '').trim();
  // Grab the first balanced-looking JSON object.
  const match = cleaned.match(/\{[\s\S]*\}/);
  const candidate = match ? match[0] : cleaned;
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function coerceBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return /^(true|yes|survive|survived|alive|lives?)$/i.test(value.trim());
  return false;
}

/**
 * Judge a single player's response against the scenario.
 * Always resolves (never throws) so one bad call can't kill a round.
 * @returns {Promise<{roleplay:string, survived:boolean, reasoning:string, badgeSuggestion:(string|null)}>}
 */
export async function judgeResponse(scenario, playerName, story) {
  const trimmed = (story || '').trim();
  if (!trimmed) {
    return {
      roleplay: `${playerName} froze, said nothing, and did absolutely nothing. The scenario did not wait.`,
      survived: false,
      reasoning: 'No response submitted.',
      badgeSuggestion: null,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.85,
        max_tokens: 400,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: buildUserMessage(scenario, playerName, trimmed) },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`LLM server responded ${res.status}: ${body.slice(0, 200)}`);
    }

    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content ?? '';
    const parsed = extractJson(text);

    if (!parsed) {
      console.error('[AIDeath] Could not parse model output:', text.slice(0, 300));
      return fallbackVerdict(playerName, 'The judge mumbled something unintelligible.');
    }

    const badge = typeof parsed.badge === 'string' && parsed.badge.trim() ? parsed.badge.trim() : null;
    return {
      roleplay: String(parsed.roleplay || `${playerName} met an uncertain fate.`).trim(),
      survived: coerceBoolean(parsed.survived),
      reasoning: String(parsed.reasoning || '').trim(),
      badgeSuggestion: badge,
    };
  } catch (err) {
    console.error('[AIDeath] Judge call failed:', err.message);
    return fallbackVerdict(
      playerName,
      'The all-knowing judge was unreachable, and the void claimed another soul.'
    );
  } finally {
    clearTimeout(timeout);
  }
}

function fallbackVerdict(playerName, roleplay) {
  return {
    roleplay: `${playerName}'s fate could not be determined. ${roleplay}`,
    survived: false,
    reasoning: 'The local model was unavailable.',
    badgeSuggestion: null,
  };
}

/**
 * Lightweight connectivity check used by /health.
 */
export async function checkModel() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${BASE_URL}/models`, {
      headers: { Authorization: `Bearer ${API_KEY}` },
      signal: controller.signal,
    });
    return { ok: res.ok, baseUrl: BASE_URL, model: MODEL };
  } catch {
    return { ok: false, baseUrl: BASE_URL, model: MODEL };
  } finally {
    clearTimeout(timeout);
  }
}

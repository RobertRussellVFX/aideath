# AIDeath

A multiplayer party game. You and your friends join a lobby; one player picks a
deadly scenario ("You are a gladiator in the colosseum. A lion approaches you.
What do you do?"). Everyone writes how they survive under a time + word limit.
Then a **local AI** roleplays each response one at a time and decides who lives
(👑) and who dies (💀). Survivors score a point and earn **badges** — iconic
titles like *Poop Master 3000* that stick next to their name.

No cloud API keys. All judging runs on a model on your own machine.

---

## Architecture

```
Friends' browsers ──(tunnel URL)──► Node server :3001 ──(localhost)──► local model :8080
                                     (client + sockets + API)            (judging, host-only)
```

- **Client** — React + Vite (`index.tsx`, `src/`).
- **Server** — Express + Socket.IO (`server/`). Serves the built client in
  production, runs all game logic, and calls the local model server-side.
- **Model** — any OpenAI-compatible local server. Defaults target llama.cpp.

---

## Quick start (Windows, one command)

On the dev machine (llama.cpp + Ollama's llama3.2 already set up):

```powershell
powershell -ExecutionPolicy Bypass -File .\start-aideath.ps1
```

This kills any stale processes (so you never hit `EADDRINUSE`), starts `llama-server` with
GPU-offload flags against the llama3.2 blob, **builds the client**, and starts the game
server in production mode. Then open **http://localhost:3001** to play. Stop everything
with `.\stop-aideath.ps1`.

### Play with friends over the internet

With the game running (`start-aideath.ps1`), open a **separate terminal** and run:

```powershell
powershell -ExecutionPolicy Bypass -File .\tunnel-aideath.ps1
```

It finds cloudflared (installed via `winget install Cloudflare.cloudflared`) and prints a
`https://…trycloudflare.com` URL. **Share that URL** — friends open it, enter a name, and
join with the room code. The local model stays on your machine; only the game is exposed.

> If you ever see "cloudflared is not recognized", it's just that your terminal's PATH
> predates the install — open a **new** terminal, or use `tunnel-aideath.ps1` which locates
> it for you. A free `trycloudflare.com` URL changes every run; keep the tunnel terminal open
> while playing.

> You only need `npm run dev` (Vite, :5173) if you're **editing the code**. For just
> playing — solo, LAN, or internet — use the single-origin server on :3001 above.

The manual steps below explain what the script does (and how to use a different model/runtime).

## 1. Run a local model

Start an OpenAI-compatible server on the host machine. With **llama.cpp**:

```bash
llama-server -m /path/to/your-model.gguf -c 4096 --port 8080
```

Verify it's up: `curl http://localhost:8080/v1/models`.

Using something else? Set `LLM_BASE_URL` in `server/.env`:

| Runtime    | LLM_BASE_URL                    |
| ---------- | ------------------------------- |
| llama.cpp  | `http://localhost:8080/v1`      |
| LM Studio  | `http://localhost:1234/v1`      |
| Ollama     | `http://localhost:11434/v1`     |

For Ollama also set `LLM_MODEL` to a pulled model name (e.g. `llama3.1`).

## 2. Install & run the server

```bash
cd server
npm install
cp .env.example .env   # adjust LLM_BASE_URL / LLM_MODEL if needed
npm run dev            # http://localhost:3001
```

## 3. Run the client

**Dev (hot reload):**

```bash
npm install
npm run dev            # http://localhost:5173
```

**Production (single origin — what you expose to friends):**

```bash
npm run build          # outputs ./dist
cd server && NODE_ENV=production npm start
```

In production the server serves `../dist`, so the whole game lives on **one port
(3001)** — sockets, API, and UI. Open `http://localhost:3001`.

## 4. Play with friends over the internet

Expose port 3001 with a tunnel and share the URL. The local model stays on
`localhost` and is never exposed.

```bash
# Cloudflare (no account needed for quick tunnels)
cloudflared tunnel --url http://localhost:3001

# or ngrok
ngrok http 3001
```

Friends open the tunnel URL, enter a name, and join with the room code.

---

## How a round works

1. Host opens the lobby and sets **who picks the prompt** (rotating / host /
   random), the **time limit**, the **word limit**, and public visibility.
2. The picker chooses a preset scenario or types a custom one.
3. Everyone writes their survival plan before time runs out.
4. The judging screen reveals each player in turn: their plan, the AI's roleplay
   of what happens, and a 👑/💀 verdict (plus any newly earned badge).
5. Results screen shows everyone's fate and updated scores. Host returns to the
   lobby for the next round.

## Configuration reference (`server/.env`)

| Variable         | Default                    | Purpose                             |
| ---------------- | -------------------------- | ----------------------------------- |
| `PORT`           | `3001`                     | Server port                         |
| `LLM_BASE_URL`   | `http://localhost:8080/v1` | OpenAI-compatible model endpoint    |
| `LLM_MODEL`      | `local-model`              | Model name the server expects       |
| `LLM_API_KEY`    | (none)                     | Optional; most local servers ignore |
| `LLM_TIMEOUT_MS` | `90000`                    | Per-judgement timeout               |
| `NODE_ENV`       | `development`              | `production` enables static serving |

> Note: the old Railway/Gemini setup has been removed. Because judging needs a
> local model, the game is hosted from your machine and shared via a tunnel
> rather than a cloud platform.

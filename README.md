# Recipes

A self-hosted Recipe Box, Multi-Source AI Importer, and Cooking-for-Engineers Summary Diagram Studio built for desktop, tablet, and phone.

Import recipes from cookbook photos, recipe websites, YouTube videos, public Facebook Reels/videos, or plain text—and turn them into clean, ad-free recipe pages with dual US/metric measurements, sticky ingredient checklists, inline cooking timers, Cook Mode, and a spreadsheet-style dependency diagram.

---

## Features

- **Multi-Source Import (`Link / URL`, `Photo(s)`, `Paste Text`, `Manual Entry`)**:
  - **Photos (up to 6 at once)**: Take multiple cookbook/handwritten card photos in sequence on mobile/tablet or upload from your device (client-side resized for fast upload).
  - **Unified Link / URL Importer**: Automatically detects recipe blogs (JSON-LD `schema.org/Recipe`), YouTube videos (title, description, captions/transcript, thumbnail, and direct Gemini video support), and public Facebook Reels/videos.
  - **Fast Schema.org Scraper (No AI)**: Extract structured recipe websites directly without calling any LLM.
- **Sticky Side-Panel Ingredients & Live Scaling**:
  - Full ingredient list at the top plus an automatically pinned sticky side panel (and mobile drawer) synced live with checkmarks as you scroll through steps and the diagram.
  - Scale servings (`0.5×`, `1×`, `2×`, or custom) and toggle display units (`Dual`, `US`, `Metric`).
- **Cooking-for-Engineers Summary Diagram**:
  - Visual grid showing ingredient prep rows feeding into merged operation cells, temperatures, and durations.
  - Interactive diagram editor and 2× retina PNG export.
- **Cook Mode, Timers & Export**:
  - **Cook Mode** keeps your screen awake (Screen Wake Lock API) while cooking.
  - Clickable duration badges start live inline countdown timers with completion alerts.
  - Print-friendly view and single-file standalone `.html` export.
- **Organization & AI Transparency**:
  - Search, deduplicated tag filters, source filters, favorites, sort options, and grid/list views.
  - Per-recipe **AI Usage & Credits** popup plus exportable diagnostic logs when debugging imports.

---

## Prerequisites

Choose either **Docker** (recommended for self-hosting) or **Node.js**:

- **Docker option**: Docker Engine + Docker Compose v2 (`docker compose`)
- **Local Node.js option**: Node.js `22+` (uses built-in `node:sqlite`) and npm `10+`

You do **not** need an AI API key just to browse starter recipes, edit recipes manually, or import Schema.org recipe websites via the built-in scraper. To import photos, unstructured websites, pasted text, or videos with AI, configure at least one AI backend below.

---

## Quick Start

### 1. Clone the Repository & Create `.env`

```bash
git clone https://github.com/robobo27/Recipes.git
cd Recipes
cp .env.example .env
```

On Windows PowerShell:

```powershell
git clone https://github.com/robobo27/Recipes.git
Set-Location Recipes
Copy-Item .env.example .env
```

Edit `.env` to add your preferred AI credentials (you can also configure or update everything later from the **Settings** button inside the web UI).

### 2. Launch with Docker (Recommended)

```bash
./scripts/start.sh --docker --build
```

On Windows PowerShell:

```powershell
.\scripts\start.ps1 -Mode docker -Build
```

Or directly with Docker Compose (builds locally from source):

```bash
docker compose up -d --build
```

Or run the pre-built multi-arch image (`linux/amd64`, `linux/arm64`) from GitHub Container Registry:

```bash
docker run -d \
  --name recipes \
  --restart unless-stopped \
  -p 3090:3090 \
  -v recipes_data:/data \
  --env-file .env \
  ghcr.io/robobo27/recipes:latest
```

Open **`http://localhost:3090`** in your browser.

### 3. Launch Locally with Node.js (No Docker)

**macOS / Linux / Git Bash / WSL:**

```bash
./scripts/build.sh --install
./scripts/start.sh --local
```

**Windows PowerShell:**

```powershell
.\scripts\build.ps1 -Install
.\scripts\start.ps1 -Mode local
```

Open **`http://localhost:3090`**. Local runs store the SQLite database and uploaded images inside `./data` (relative to the repository root, or wherever `DATA_DIR` points).

---

## Setting Up AI Providers & API Keys

Settings can be provided via `.env` (defaults on first boot) or edited anytime inside the app under **Settings** (persisted in SQLite). Environment variables serve as initial defaults if no saved settings exist yet in the database.

### Option 1: Google Gemini Cloud API (Recommended Default)

Gemini handles photos (cookbook pages, handwritten cards), websites, pasted text, and direct YouTube video URLs accurately and fast.

#### Method A: Gemini API Key (Easiest)

1. Visit [Google AI Studio](https://aistudio.google.com/apikey) and sign in with your Google account.
2. Click **Create API key** and copy the generated key (`AIza...`).
3. Add it to `.env` before starting:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-2.5-flash
   ```
   *Or* start the app, open **Settings → 1. Gemini Cloud API**, choose **Gemini API Key**, paste your key, click **Save Settings**, and click **Test Gemini**.

#### Method B: Google Account OAuth 2.0 (Optional)

If you prefer signing in with a Google Cloud OAuth Client instead of a static API key:

1. Open [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials).
2. Enable the **Generative Language API** (`generativelanguage.googleapis.com`) for your project and configure the **OAuth consent screen**.
3. Create an **OAuth client ID** (Application type: **Web application**).
4. Add an **Authorized redirect URI** matching how you access Recipes:
   - Local default: `http://localhost:3090/api/auth/google/callback`
   - Custom domain (e.g., behind Caddy): `https://recipes.example.com/api/auth/google/callback`
5. Set the values in `.env` or in **Settings → 1. Gemini Cloud API → Google Account Sign-In (OAuth 2.0)**:
   ```env
   GOOGLE_CLIENT_ID=your_client_id.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=your_client_secret
   GOOGLE_REDIRECT_URI=http://localhost:3090/api/auth/google/callback
   ```
6. Click **Save Settings**, then **Sign in with Google**.

---

### Option 2: Connecting to a Local LLM (Ollama — With or Without an API Key)

Run recipe extraction privately on your own hardware or home server using [Ollama](https://ollama.com/) or any Ollama-compatible proxy (Open WebUI, LiteLLM, reverse proxy, or Ollama Cloud).

#### Step 1: Install Ollama & Pull a Model

Pull at least one instruction-following model. For photo imports, use a vision-capable model such as `gemma4:12b`, `gemma3:12b`, or `llama3.2-vision`:

```bash
ollama pull gemma4:12b
```

#### Step 2: Configure `OLLAMA_BASE_URL`

| Where Recipes Runs | Where Ollama Runs | `OLLAMA_BASE_URL` |
|---|---|---|
| Local Node.js (`--local` / `--dev`) | Same machine | `http://127.0.0.1:11434` |
| Docker Compose (`--docker`) | Host machine | `http://host.docker.internal:11434` |
| Either | Another machine / LAN server | `http://<server-ip-or-host>:11434` |
| Docker or Local | Open WebUI Ollama proxy | `http://host.docker.internal:3000/ollama` (or `http://<host>:3000/ollama`) |

> **Linux / WSL Docker Tip:** By default, Ollama only listens on `127.0.0.1:11434`. If Recipes is running inside Docker and needs to reach Ollama on the Linux/WSL host, configure Ollama to listen on all interfaces (`OLLAMA_HOST=0.0.0.0:11434`) and ensure your firewall allows port `11434` from the Docker bridge subnet. On Windows/macOS Docker Desktop, `http://host.docker.internal:11434` works out of the box when Ollama binds to `0.0.0.0` or Docker Desktop proxies it.

#### Step 3: Add an API Key (Optional)

Standard local Ollama does **not** require an API key (`OLLAMA_API_KEY` can stay blank).

If your LLM endpoint sits behind authentication—such as **Open WebUI's `/ollama` proxy**, **LiteLLM**, **Ollama Cloud**, or a Bearer-authenticated reverse proxy—Recipes automatically sends `Authorization: Bearer <OLLAMA_API_KEY>` on model listing, connection testing, and inference requests:

- **Via `.env`**:
  ```env
  OLLAMA_BASE_URL=http://host.docker.internal:3000/ollama
  OLLAMA_API_KEY=sk-your-local-llm-or-proxy-token
  OLLAMA_MODEL=gemma4:12b
  ```
- **Via the Web UI**:
  1. Open **Settings → 2. Local Ollama / Local LLM**.
  2. Set **Ollama Base URL** and paste your token into **API Key (Optional)**.
  3. Click **Refresh Models** to populate installed models and **Test Ollama** to confirm connectivity.
  4. Optionally set **Default AI Provider** at the top of Settings to **Local Ollama**.

---

### Option 3: No AI / Zero API Keys (`Fast Schema.org Scraper`)

When importing a recipe URL in **Add Recipe → Link / URL**, select **Fast Schema.org Scraper (No AI)** in the **AI Processing Route** dropdown to parse standard `schema.org/Recipe` JSON-LD directly without using any API keys or LLM calls.

---

## Build & Launch Scripts Reference

Cross-platform helper scripts live in `scripts/` alongside root `npm` commands:

| Task | Bash (`macOS` / `Linux` / `WSL`) | PowerShell (`Windows`) | npm Command |
|---|---|---|---|
| Install, test, typecheck & build | `./scripts/build.sh` | `.\scripts\build.ps1` | `npm test && npm run typecheck && npm run build` |
| Install & build + Docker image | `./scripts/build.sh --install --docker` | `.\scripts\build.ps1 -Install -Docker` | `docker compose build` |
| Start with Docker (build & detach) | `./scripts/start.sh --docker --build` | `.\scripts\start.ps1 -Mode docker -Build` | `npm run docker:up` |
| Stop Docker container | `./scripts/start.sh --stop` | `.\scripts\start.ps1 -Mode stop` | `npm run docker:down` |
| Start local production server | `./scripts/start.sh --local` | `.\scripts\start.ps1 -Mode local` | `npm run build && npm start` |
| Start hot-reload dev servers | `./scripts/start.sh --dev` | `.\scripts\start.ps1 -Mode dev` | `npm run dev` |

---

## Optional: Reverse Proxy with Caddy

Caddy is **completely optional**. By default, Recipes listens directly on `http://localhost:3090`.

If you want automatic HTTPS on your own domain or a clean local network URL, see [`caddy/Caddyfile.example`](caddy/Caddyfile.example):

```caddyfile
recipes.example.com {
	reverse_proxy localhost:3090
}
```

Or for HTTP on a local home network:

```caddyfile
http://recipes.local {
	reverse_proxy localhost:3090
}
```

If you enable Google OAuth behind Caddy, update `GOOGLE_REDIRECT_URI` in `.env` (and in Google Cloud Console) to match your external URL, e.g. `https://recipes.example.com/api/auth/google/callback`.

---

## Security & Hardening

- **Optional Authentication (`APP_PASSWORD`)**: By default, Recipes assumes a trusted localhost/private LAN environment. If you expose it on a shared network or internet-facing reverse proxy, set `APP_PASSWORD` (and optionally `APP_USERNAME`, default `admin`) in `.env` to enable HTTP Basic Auth on all routes (except `/api/health`), or enforce authentication at your reverse proxy (e.g., Caddy `basic_auth`).
- **Bind Host (`BIND_HOST`)**: Set `BIND_HOST=127.0.0.1` in `.env` if Recipes should only accept connections from localhost or a reverse proxy running on the same host.
- **Credential Encryption at Rest (`SETTINGS_ENCRYPTION_KEY`)**: Set `SETTINGS_ENCRYPTION_KEY` to a strong random secret in `.env` to encrypt API keys, OAuth client secrets, and OAuth tokens in SQLite using AES-256-GCM.
- **Container Privilege Drop**: The Docker image drops privileges to the non-root `node` user (`su-exec node`) and keeps `/data/recipes.db` restricted (`0600`).

---

## Data Persistence & Backups

- **Docker**: Data (`recipes.db`, WAL files, and uploaded/downloaded images under `uploads/`) is stored in the named Docker volume `recipes_data` mounted at `/data`. Rebuilding or recreating the container with `docker compose up -d --build` preserves all recipes and settings. Avoid `docker compose down -v` unless you intend to delete the volume.
- **Local Node.js**: Data is written to `./data` (or the directory specified by `DATA_DIR`).

To inspect what Docker sees or share diagnostic output when debugging an import failure:
- Open **Settings → Copy Diagnostics Log**, or click **Copy Log** inside any failed import card. API keys and OAuth secrets are automatically masked/omitted.

---

## Project Structure

```text
├── client/          # React 19 + Vite + Tailwind CSS frontend
├── server/          # Express + Node.js SQLite backend, extractors, and tests
├── shared/          # Shared types, unit conversions, diagram layout, HTML export, JSON repair
├── scripts/         # Build and launch scripts
├── caddy/           # Optional Caddyfile reverse-proxy example
├── Dockerfile       # Multi-stage production container build
├── docker-compose.yml
└── .env.example
```

---

## Development & Verification

```bash
npm install
npm test        # Runs unit tests in @recipes/shared and @recipes/server
npm run typecheck
npm run build
```

Docker logs can be viewed anytime with:

```bash
npm run docker:logs
```

---

## License

Licensed under the [MIT License](LICENSE).

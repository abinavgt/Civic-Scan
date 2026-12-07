<div align="center">

# CivicScan

**India Civic Issue Triage, GPS Verification, AI Voice Guide & Closed-Loop Transparency**

> *"Groq Vision verifies. The citizen confirms. CivicScan records."*  
> *Independent civic transparency prototype — not affiliated with Government.*

[![Groq AI](https://img.shields.io/badge/AI-Groq%20Vision%20%26%20Whisper-F55036)](https://console.groq.com/)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React + TypeScript](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-3178C6?logo=react&logoColor=white)](https://react.dev/)
[![Render](https://img.shields.io/badge/Deploy-Render%20%2B%20Vercel-46E3B7)](DEPLOY.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](LICENSE)

</div>

---

## Core Features

- **Immediate Photo Gate & Privacy Hardening:** Uploaded photos (`JPEG`/`PNG`/`WEBP` ≤ `8 MB`) are resized (`> 2048 px`), stripped of EXIF/GPS metadata via Pillow, and verified by Groq Vision (`POST /api/validate-image`) to accept real urban civic issues while rejecting emojis, selfies, screenshots, and unrelated rooms.
- **India Map Pinning, Live IP GPS & 100 m Deduplication:** Pin issues anywhere in India using **Use Current GPS** (renders a permanent `GPS PIN` tooltip displaying your IP address & coordinates beside the red marker) or manual map selection, with `100 m / 7-day` spatial deduplication keeping citizen reports isolated from the 15 India demonstration records.
- **Multilingual Voice Note & Audio Playback:** Record up to 30 seconds of voice evidence, play it back cleanly before submission, and transcribe via Groq Whisper (`whisper-large-v3-turbo`).
- **Civic AI Voice & Step Assistant:** Sticky bottom-right **Civic** assistant (`How can I help you?`) with inline step marks (`Photo` → `Location` → `Voice` → `Confirm`), <= 3-line concise answers, **New Chat** reset, interactive quick topics, and speech input/output (`SpeechRecognition` + Groq Whisper + SAPI/Web Speech TTS).
- **Token-Gated Officer Triage & Before-vs-After Verification:** Updating statuses in **§4 Officer Triage** requires a server-verified `OFFICER_KEY` (demo key: `abinav`, 30-minute inactivity expiry, manual **Lock** button), an AI-checked clean **After** photo (`POST /api/reports/{id}/verify-resolution`), explicit officer confirmation, and audit `status_history` with **Reopen** support.

---

## Manual Environment Setup (`backend/.env`)

> **Important:** `backend/.env` is explicitly excluded by [`.gitignore`](.gitignore) so your Groq API key stays **hidden on GitHub** while working directly on your local machine.  
> Create `backend/.env` manually before running the backend locally.

### Step 1 — Create `backend/.env`

**Windows (PowerShell):**
```powershell
cd backend
Copy-Item .env.example .env
```

**macOS / Linux:**
```bash
cd backend
cp .env.example .env
```

### Step 2 — Add Your Groq API Key inside `backend/.env`

Open `backend/.env` in any text editor and replace `your_groq_api_key_here` with your key from [Groq Console](https://console.groq.com/keys):

```env
GROQ_API_KEY=gsk_your_actual_groq_api_key_here
GROQ_MODEL=meta-llama/llama-4-scout-17b-16e-instruct
GROQ_FALLBACK_MODELS=meta-llama/llama-4-maverick-17b-128e-instruct,qwen/qwen3.8-27b
GROQ_AUDIO_MODEL=whisper-large-v3-turbo
OFFICER_KEY=abinav
STORAGE_BACKEND=local
CORS_ORIGINS=http://localhost:5173
RATE_LIMIT_PER_HOUR=60
DAILY_GEMINI_CAP=300
```

> Never run `git add -f backend/.env`. Keep `.env` untracked so secrets never reach GitHub.

---

## Quick Local Run

### 1. Backend (`FastAPI` + `uvicorn`)

```powershell
cd backend
pip install -r requirements.txt
$env:PYTHONUTF8 = "1"
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

If `frontend/dist` has been built (`npm run build`), visiting `http://127.0.0.1:8000/` serves the full unified app (frontend + API) from one port.

Run the backend test suite (`32` tests):

```powershell
cd backend
$env:PYTHONUTF8 = "1"
python -m pytest -v
```

### 2. Frontend (`React` + `Vite` dev or production build)

```powershell
cd frontend
npm install
npm run build     # builds static bundle to frontend/dist (served by FastAPI on :8000)
# OR for hot-reload dev:
npm run dev       # runs on http://localhost:5173 targeting http://localhost:8000
```

---

## Deployment (Render & Vercel)

This repository includes ready-to-use configs for both **Render** ([`render.yaml`](render.yaml) + [`Dockerfile`](Dockerfile)) and **Vercel** ([`frontend/vercel.json`](frontend/vercel.json)).

1. **Render (Full-Stack Single URL):** Connect this GitHub repo in Render → **New Blueprint**, then paste `GROQ_API_KEY` and `OFFICER_KEY` in Render's Environment Variables dashboard (since `backend/.env` is not in GitHub).
2. **Vercel Frontend + Render Backend:** Deploy the backend to Render first, import `frontend/` into Vercel with `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`, and set `CORS_ORIGINS=https://<your-vercel-app>.vercel.app` in Render.

See [`DEPLOY.md`](DEPLOY.md) for full details.

<div align="center">

# CivicSignal

**Multimodal civic issue intake, spatial deduplication, and AI-verified resolution for Bengaluru**

> *"Gemini proposes. The citizen confirms. CivicSignal records."*  
> *Independent civic transparency prototype — not affiliated with BBMP/GBA.*

[![Google Gemini](https://img.shields.io/badge/AI-Google%20Gemini-4285F4?logo=googlegemini&logoColor=white)](https://ai.google.dev/)
[![Google Cloud Run](https://img.shields.io/badge/Deploy-Google%20Cloud%20Run-1A73E8?logo=googlecloud&logoColor=white)](https://cloud.google.com/run)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React + TypeScript](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-3178C6?logo=react&logoColor=white)](https://react.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](LICENSE)

### [🎥 Watch Full Demo Walkthrough (YouTube)](https://youtu.be/HxHfaXXFCaM) • [🏆 Kaggle Writeup](https://www.kaggle.com/competitions/gemini-4-sprints-bangalore-edition/writeups/civicsignal-gemini-triage)

*(Built for Google Gemini 4 Sprints: Bangalore Edition — live Cloud Run instance was active during the sprint window and is now paused to conserve credits; run locally in 2 minutes below.)*

</div>
---

## Why CivicSignal

- **Visual-Evidence Triage & Non-Civic Guard:** Rejects non-civic photos (indoor scenes, appliances, blurry uploads) and grounds category, priority, and `severity_reason` strictly in the submitted photo, optional multilingual note (Kannada, Hindi, Tamil, English), and voice recording (`<= 5 MB`), requiring explicit citizen confirmation before creating any record.
- **100 m / 7-Day Spatial Deduplication:** Strips all EXIF/GPS metadata on upload via Pillow while checking citizen-pinned Leaflet + OpenStreetMap coordinates against open same-category reports (`SUBMITTED` / `UNDER_REVIEW`) within `100` meters and `7` days—keeping seeded Bengaluru sample data isolated from live citizen submissions.
- **AI-Verified Closed-Loop Resolution:** Officers run side-by-side **Before vs. After** verification through Gemini (`POST /api/reports/{id}/verify-resolution`) paired with a pixel-equality guard so duplicate before-photos never mark an unfixed hazard as resolved.

---

## System Architecture

```mermaid
flowchart LR
    Citizen["Citizen Intake\n(Photo + Multilingual Note / Voice + Leaflet/OSM Pin)"]
    API["FastAPI Backend\n(8 MB Stream Guard, Pillow EXIF Strip, Per-IP & Daily Quota Guards)"]
    Stage1["Optional Stage 1 Gate\n(GEMINI_DECISION_MODEL, skipped unless set)"]
    Gemini["Google Gemini Stage 2\n(gemini-3.8-flash + fallback chain)"]
    Guards["Python Post-Guards & Dedup\n(apply_guards >= 0.55, 100 m Haversine, Deterministic Department Map)"]
    Confirm["Citizen Review & 30-Min Single-Use Session\n(Explicit Confirmation Required)"]
    Feed["Public Feed, Analytics & Leaflet Map\n(Citizen vs. Sample Data Separation)"]
    Officer["Simulated Officer Triage\n(Forward-Only Status + Gemini Before/After Verification)"]

    Citizen --> API
    API --> Stage1
    Stage1 --> Gemini
    API --> Gemini
    Gemini --> Guards
    Guards --> Confirm
    Confirm -->|POST /complaints| Feed
    Feed --> Officer
```

---

## Key Engineering & Security Guarantees

- **Strict Structured Output & Visual Grounding:** Gemini responses are constrained to the `GeminiOutput` schema (`category`, `severity`, `severity_reason`, `confidence`, `image_quality_ok`, `summary_en`, `detected_language`). `severity_reason` is derived solely from visible physical evidence, and `apply_guards()` blocks submission (`can_submit=false`) below `0.55` confidence or on non-civic/blurry images.
- **Image Privacy & Upload Hardening:** Streaming upload bounds reject payloads `> 8 MB` (images) and `> 5 MB` (audio) with HTTP `413`; Pillow decodes, validates (`JPEG`/`PNG`/`WEBP`), resizes oversized photos (`> 2048 px` `LANCZOS`), and re-encodes pixels cleanly to strip EXIF/GPS metadata.
- **XSS-Safe Mapping & Input Bounds:** Citizen `readable_address` inputs are capped (`max_length=200`), and every interpolated ticket field in Leaflet map popups (`ticket_id`, `category`, `severity`, `readable_address`, `possible_duplicate_of`, `status`) passes through `escapeHtml()`.
- **Forward-Only Ticket State Machine:** Both `LocalStorage` and `FirestoreStorage` enforce forward-only transitions (`SUBMITTED` -> `UNDER_REVIEW` -> `RESOLVED`), rejecting backward transitions with HTTP `409` while protecting officer actions behind constant-time `X-Demo-Token` verification (`>= 16` chars).
- **Resilience & Quota Protection:** Non-blocking `run_in_threadpool` Gemini calls fail over across `GEMINI_FALLBACK_MODELS` (returning HTTP `503` + `Retry-After: 30` only if every model exhausts), guarded by sliding-window per-IP limiting (`RATE_LIMIT_PER_HOUR`, default `60`) and an instance UTC daily cap (`DAILY_GEMINI_CAP`, default `300`).
- **Automated Verification:** `28` passing `pytest` tests (`backend/tests/test_api.py`) cover EXIF stripping, schema guards, model fallback, duplicate boundaries across all `6` categories, concurrency locks, XSS input bounds, forward-only status transitions, and quota enforcement.

---

## Quick Local Run

### 1. Backend (FastAPI + Python 3.12)

Configure `backend/.env` with `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`, and `DEMO_TOKEN` (`>= 16` characters), then run:

```powershell
cd backend
$env:PYTHONUTF8 = "1"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

Run automated tests (`28` tests):

```powershell
cd backend
$env:PYTHONUTF8 = "1"
.\.venv\Scripts\python.exe -m pytest -v
```

### 2. Frontend (React + TypeScript + Vite)

```powershell
cd frontend
npm install
npm run dev
```

Vite dev server runs on `http://localhost:5173` and targets `http://localhost:8000` (override with `VITE_API_BASE_URL`).

---

## Deploy to Google Cloud Run

Create a gitignored `env.yaml` (see [DEPLOY.md](DEPLOY.md) for Firestore + private GCS setup, Secret Manager patterns, and all environment variables):

```bash
gcloud run deploy civicsignal \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --port 8080 \
  --min-instances 1 \
  --max-instances 1 \
  --env-vars-file env.yaml
```

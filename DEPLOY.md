# Deploying CivicScan (Render, Vercel & Cloud Run)

CivicScan packages the React/Vite frontend and FastAPI backend into a single container ([Dockerfile](Dockerfile)) listening on `${PORT:-8080}`, OR you can deploy the FastAPI backend on **Render** (`render.yaml`) and the Vite frontend on **Vercel** (`frontend/vercel.json`).

---

## Quick Deploy: Render (Full-Stack Single Service)

Uses the included [render.yaml](render.yaml) Blueprint and multi-stage [Dockerfile](Dockerfile).

1. Connect the GitHub repository (`abinavgt/Civiv-Scan`) in Render (`New +` → `Blueprint` or `Web Service` → `Docker`).
2. Set the required environment variables:
   - `GROQ_API_KEY`: your Groq API key
   - `OFFICER_KEY`: `abinav` *(or a strong production officer key)*
   - `STORAGE_BACKEND`: `local` *(or `firestore` with `GCP_PROJECT_ID` & `GCS_BUCKET_NAME`)*
   - `GROQ_MODEL`: `meta-llama/llama-4-scout-17b-16e-instruct`
   - `GROQ_FALLBACK_MODELS`: `meta-llama/llama-4-maverick-17b-128e-instruct,qwen/qwen3.8-27b`
   - `GROQ_AUDIO_MODEL`: `whisper-large-v3-turbo`
3. Deploy — Render builds `frontend/dist` and serves both the SPA and API from `https://<your-service>.onrender.com` (health check `/health`).

## Split Deploy: Render (Backend) + Vercel (Frontend)

1. Deploy the backend on **Render** (steps above) and note its URL `https://<your-render-service>.onrender.com`.
2. In **Vercel**, import the same GitHub repository and set:
   - **Root Directory:** `frontend` (uses [frontend/vercel.json](frontend/vercel.json))
   - **Environment Variable:** `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`
3. In **Render**, set `CORS_ORIGINS=https://<your-vercel-app>.vercel.app` (comma-separated if multiple) and redeploy.

---

# Legacy Cloud Run Notes (Google Cloud Run)

CivicSignal packages the React/Vite frontend and FastAPI backend into a single container (`Dockerfile`) listening on `PORT=8080` (`uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}`).

---

## 1. Prerequisites

1. **Google Cloud CLI (`gcloud`)** authenticated against your target project:
   ```bash
   gcloud auth login
   gcloud config set project <YOUR_PROJECT_ID>
   ```
2. **Gemini API Key** from Google AI Studio (`GEMINI_API_KEY`).
3. **Strong Demo Officer Token** (`DEMO_TOKEN`, >= 16 random characters; never use default/example strings).

---

## 2. Required Google Cloud APIs

```bash
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  firestore.googleapis.com \
  storage.googleapis.com
```

---

## 3. Environment Variables (Reference)

| Variable | Description |
|---|---|
| `GEMINI_API_KEY` | Server-side Gemini API key (never exposed to frontend) |
| `GEMINI_MODEL` | Primary Gemini model ID (e.g., `gemini-4-hydrogen`) |
| `GEMINI_FALLBACK_MODELS` | Comma-separated fallback model IDs |
| `GEMINI_DECISION_MODEL` | Optional Stage 1 gate model (skipped by default unless explicitly configured) |
| `STORAGE_BACKEND` | `local` (ephemeral single-container demo) or `firestore` (persistent Firestore + GCS) |
| `GCP_PROJECT_ID` | GCP project ID (used when `STORAGE_BACKEND=firestore`) |
| `GCS_BUCKET_NAME` | Private Cloud Storage bucket name (**required** when `STORAGE_BACKEND=firestore`) |
| `DEMO_TOKEN` | Server-side token (>= 16 chars) protecting simulated officer triage & verification |
| `RATE_LIMIT_PER_HOUR` | Per-IP `/analyze` rate limit per hour (default: `60`) |
| `DAILY_GEMINI_CAP` | Instance-wide UTC daily cap across `/analyze` and `/verify-resolution` Gemini calls (default: `300`) |
| `CORS_ORIGINS` | Comma-separated allowed origins (defaults to `http://localhost:5173`; unnecessary for same-origin single-container) |

---

## 4. Firestore & Private GCS Configuration (Production Mode)

1. **Firestore (Native mode):**
   ```bash
   gcloud firestore databases create --location=asia-south1 --type=firestore-native
   ```
2. **Private Cloud Storage Bucket (uniform bucket-level access, public access prevented):**
   ```bash
   gcloud storage buckets create gs://<YOUR_BUCKET> \
     --location=asia-south1 \
     --uniform-bucket-level-access \
     --public-access-prevention
   ```
   All uploaded citizen photos and after-resolution photos are stored as private objects (`tickets/{ticket_id}.{ext}`, `sessions/{session_id}.{ext}`) and proxied through FastAPI (`/complaints/{ticket_id}/photo`) — never as base64 in Firestore and never with public ACLs.

---

## 5. Least-Privilege Service Account Permissions

Create a dedicated Cloud Run runtime service account with only Firestore data access and bucket-scoped Storage object permissions:

```bash
gcloud iam service-accounts create civicsignal-runner \
  --display-name="CivicSignal Cloud Run Runtime"

gcloud projects add-iam-policy-binding <YOUR_PROJECT_ID> \
  --member="serviceAccount:civicsignal-runner@<YOUR_PROJECT_ID>.iam.gserviceaccount.com" \
  --role="roles/datastore.user"

gcloud storage buckets add-iam-policy-binding gs://<YOUR_BUCKET> \
  --member="serviceAccount:civicsignal-runner@<YOUR_PROJECT_ID>.iam.gserviceaccount.com" \
  --role="roles/storage.objectAdmin"
```

---

## 6. Cloud Run Deployment Commands

### Option A: Zero-Setup Single-Container Demo Mode (`STORAGE_BACKEND=local`)

> **Ephemeral Storage Note:** When `STORAGE_BACKEND=local`, uploaded photos and `store.json` live on the container's filesystem. Pin `--min-instances 1 --max-instances 1` so all requests hit the same instance, and use `env.yaml` (already in `.gitignore`) so comma-separated `GEMINI_FALLBACK_MODELS` values never break CLI parsing.

Create `env.yaml` locally (never commit):

```yaml
GEMINI_API_KEY: "<YOUR_KEY>"
GEMINI_MODEL: "gemini-4-hydrogen"
GEMINI_FALLBACK_MODELS: "gemini-3.5-flash-lite,gemini-4-neon,gemini-4-argon"
STORAGE_BACKEND: "local"
DEMO_TOKEN: "<16_PLUS_CHAR_RANDOM_TOKEN>"
RATE_LIMIT_PER_HOUR: "60"
DAILY_GEMINI_CAP: "300"
```

Deploy with:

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

### Option B: Full Firestore + Private GCS Production Mode (`STORAGE_BACKEND=firestore` + Secret Manager)

**Recommended Production Pattern:** Store `GEMINI_API_KEY` and `DEMO_TOKEN` in Google Secret Manager and mount them via `--set-secrets` alongside `env.yaml` (containing only non-secret config):

```bash
gcloud run deploy civicsignal \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --port 8080 \
  --min-instances 1 \
  --max-instances 1 \
  --service-account="civicsignal-runner@<YOUR_PROJECT_ID>.iam.gserviceaccount.com" \
  --set-secrets="GEMINI_API_KEY=gemini-api-key:latest,DEMO_TOKEN=civicsignal-demo-token:latest" \
  --env-vars-file env.yaml
```

### Option C: Split Cloud Run Backend + External Frontend Hosting (e.g. Firebase Hosting)

Deploy the backend using Option B with `--set-env-vars ...,CORS_ORIGINS=https://<YOUR_FRONTEND_DOMAIN>` and build `frontend/` with `VITE_API_BASE_URL=https://<YOUR_CLOUD_RUN_URL>`.

---

## 7. Local Container Smoke Test

```bash
docker build -t civicsignal .
docker run --rm -p 8080:8080 \
  -e GEMINI_API_KEY="<YOUR_KEY>" \
  -e GEMINI_MODEL="gemini-4-hydrogen" \
  -e GEMINI_FALLBACK_MODELS="gemini-3.5-flash-lite,gemini-4-neon,gemini-4-argon" \
  -e STORAGE_BACKEND="local" \
  -e DEMO_TOKEN="<16_PLUS_CHAR_RANDOM_TOKEN>" \
  civicsignal
```

---

## 8. Post-Deploy Smoke Tests

```bash
# 1. Health & non-secret runtime config
curl -sS https://<SERVICE_URL>/health

# 2. Sample analysis (Bengaluru coordinates)
curl -sS -X POST https://<SERVICE_URL>/analyze \
  -F "photo=@demo_photos/pothole.jpg" \
  -F "citizen_text=Deep pothole on 100 Feet Road" \
  -F "lat=12.9784" \
  -F "lng=77.6408"

# 3. Public feed check
curl -sS "https://<SERVICE_URL>/complaints?limit=5"
```

---

## 9. Rollback Instructions

List recent revisions and shift 100% traffic back to the previous healthy revision:

```bash
gcloud run revisions list --service=civicsignal --region=asia-south1
gcloud run services update-traffic civicsignal \
  --region=asia-south1 \
  --to-revisions=<PREVIOUS_REVISION>=100
```

---

## 10. Storage Consistency Notes

- **Local (`STORAGE_BACKEND=local`):** Uses a process-wide threading lock (`LocalStorage`) around `store.json` and `uploads/`. If `store.json` persistence fails, newly written image files are unlinked and analysis sessions are rolled back.
- **Cloud (`STORAGE_BACKEND=firestore`):** Analysis session consumption uses `@firestore.transactional` to prevent concurrent double-submission. Because Firestore and Google Cloud Storage do not share a cross-service distributed transaction, `FirestoreStorage.create_ticket` uploads to GCS first and runs best-effort GCS blob deletion if the Firestore write fails; session consumption is rolled back via `release_session` on failure.

---

## 11. Estimated Resource & Cost Considerations (Estimates Only)

- **Cloud Run:** 1 vCPU / 512 MiB RAM with min-instances `0` (scale-to-zero) typically stays within GCP's monthly free tier for low-traffic demos (~USD \$0–\$5/month depending on traffic).
- **Firestore + GCS:** Low-volume prototype storage and reads/writes typically fall within free-tier quotas (~USD \$0–\$2/month).
- **Gemini API:** Pay-per-token/image/audio call according to your Google AI / Vertex AI plan; `/analyze` enforces `RATE_LIMIT_PER_HOUR` (default `60` req/hr/IP) and both Gemini endpoints enforce `DAILY_GEMINI_CAP` (default `300` calls/UTC day) to protect quota.

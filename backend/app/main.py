import base64
import hmac
import os
import secrets
import threading
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from dotenv import dotenv_values, load_dotenv
import httpx
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from app.gemini_service import (
    AudioValidationError,
    GeminiUnavailableError,
    ImageValidationError,
    MAX_AUDIO_BYTES,
    MAX_IMAGE_BYTES,
    analyze_civic_issue,
    ask_civic_assistant,
    synthesize_speech_wav,
    transcribe_civic_bot_audio,
    validate_and_strip_image,
    validate_civic_image,
    verify_resolution_with_gemini,
)
from app.schemas import (
    AnalyzeResponse,
    Category,
    CivicAnalysis,
    CivicBotRequest,
    CivicBotResponse,
    CreateComplaintRequest,
    DashboardMetrics,
    DashboardSummary,
    DuplicatePreview,
    ImageValidationResult,
    OfficerLoginRequest,
    OfficerLoginResponse,
    PipelineTrace,
    ReopenReportRequest,
    ResolveReportRequest,
    ReviewStatus,
    Ticket,
    TicketListResponse,
    TicketStatus,
    UpdateStatusRequest,
    VerificationVerdict,
)
from app.storage import (
    InvalidStatusTransition,
    SessionAlreadyUsedError,
    SessionExpiredError,
    SessionNotFoundError,
    StorageBackend,
    get_storage,
)

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

RATE_LIMIT_MAX = int(os.getenv("RATE_LIMIT_PER_HOUR", "60"))
RATE_LIMIT_WINDOW_SECONDS = 3600
DAILY_GEMINI_CAP = int(os.getenv("DAILY_GEMINI_CAP", "300"))


class DailyGeminiQuotaLimiter:
    """Thread-safe UTC daily cap across Gemini-backed endpoints on this instance."""

    def __init__(self, max_requests: int = DAILY_GEMINI_CAP) -> None:
        self.max_requests = max_requests
        self._day: Optional[str] = None
        self._count: int = 0
        self._lock = threading.Lock()

    def check_and_record(self) -> None:
        today = datetime.now(timezone.utc).date().isoformat()
        with self._lock:
            if self._day != today:
                self._day = today
                self._count = 0
            if self._count >= self.max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=(
                        f"Daily Gemini quota limit reached (max {self.max_requests} requests per UTC day). "
                        "Please retry after UTC midnight."
                    ),
                    headers={"Retry-After": "3600"},
                )
            self._count += 1

    def reset(self) -> None:
        with self._lock:
            self._day = None
            self._count = 0


class AnalyzeRateLimiter:
    """In-memory per-IP sliding window rate limiter."""

    def __init__(self, max_requests: int = RATE_LIMIT_MAX, window_seconds: int = RATE_LIMIT_WINDOW_SECONDS) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, list[float]] = defaultdict(list)
        self._lock = threading.Lock()

    def check_and_record(self, client_ip: str) -> None:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            recent = [t for t in self._hits[client_ip] if t > cutoff]
            if len(recent) >= self.max_requests:
                self._hits[client_ip] = recent
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Rate limit exceeded: max {self.max_requests} /analyze requests per hour per IP.",
                )
            recent.append(now)
            self._hits[client_ip] = recent

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


OFFICER_SESSION_TTL_SECONDS = int(os.getenv("OFFICER_SESSION_TTL_SECONDS", str(30 * 60)))
OFFICER_LOGIN_MAX_ATTEMPTS = int(os.getenv("OFFICER_LOGIN_MAX_ATTEMPTS", "5"))
OFFICER_LOGIN_WINDOW_SECONDS = int(os.getenv("OFFICER_LOGIN_WINDOW_SECONDS", str(15 * 60)))
_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"


def _get_expected_env_key(env_var: str, default_value: str, label: str) -> str:
    raw = os.getenv(env_var)
    if (raw is None or not raw.strip()) and _ENV_PATH.is_file():
        env_val = dotenv_values(_ENV_PATH).get(env_var)
        if env_val and env_val.strip():
            os.environ[env_var] = env_val.strip()
            raw = env_val
    expected = default_value if raw is None else raw.strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Server {label} is not configured.",
        )
    return expected


def _get_expected_officer_key() -> str:
    return _get_expected_env_key("OFFICER_KEY", "abinav", "OFFICER_KEY")


class OfficerSessionManager:
    """In-memory key rate limiter + short-lived sliding-inactivity session store."""

    def __init__(
        self,
        ttl_seconds: int = OFFICER_SESSION_TTL_SECONDS,
        max_attempts: int = OFFICER_LOGIN_MAX_ATTEMPTS,
        window_seconds: int = OFFICER_LOGIN_WINDOW_SECONDS,
        role_label: str = "officer",
        key_fetcher: Any = None,
        missing_token_msg: str = "Enter officer key to update status.",
    ) -> None:
        self.ttl_seconds = ttl_seconds
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self.role_label = role_label
        self._key_fetcher = key_fetcher or _get_expected_officer_key
        self.missing_token_msg = missing_token_msg
        self._sessions: dict[str, dict[str, float]] = {}
        self._failed_attempts: dict[str, list[float]] = defaultdict(list)
        self._lock = threading.Lock()

    def login(self, supplied_key: str, client_ip: str) -> tuple[str, int]:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            recent_fails = [t for t in self._failed_attempts[client_ip] if t > cutoff]
            self._failed_attempts[client_ip] = recent_fails
            if len(recent_fails) >= self.max_attempts:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Too many invalid {self.role_label} key attempts. Please wait and try again.",
                    headers={"Retry-After": str(self.window_seconds)},
                )

        expected = self._key_fetcher()
        if not hmac.compare_digest((supplied_key or "").strip(), expected):
            with self._lock:
                self._failed_attempts[client_ip].append(now)
                remaining = max(0, self.max_attempts - len(self._failed_attempts[client_ip]))
            detail = (
                f"Invalid {self.role_label} key."
                if remaining > 0
                else f"Invalid {self.role_label} key. Too many attempts; please wait before retrying."
            )
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=detail)

        token = secrets.token_urlsafe(32)
        with self._lock:
            self._failed_attempts.pop(client_ip, None)
            self._sessions[token] = {"created_at": now, "last_active": now}
        return token, self.ttl_seconds

    def validate_and_touch(self, token: Optional[str]) -> str:
        if not token:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=self.missing_token_msg,
            )
        now = time.monotonic()
        with self._lock:
            sess = self._sessions.get(token)
            if sess is None:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"Invalid or expired {self.role_label} session token.",
                )
            if now - sess["last_active"] > self.ttl_seconds:
                self._sessions.pop(token, None)
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"{self.role_label.capitalize()} session expired after 30 minutes of inactivity.",
                )
            sess["last_active"] = now
            return token

    def get_remaining_seconds(self, token: Optional[str]) -> int:
        if not token:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"{self.role_label.capitalize()} session required.",
            )
        now = time.monotonic()
        with self._lock:
            sess = self._sessions.get(token)
            if sess is None:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"Invalid or expired {self.role_label} session token.",
                )
            elapsed = now - sess["last_active"]
            if elapsed > self.ttl_seconds:
                self._sessions.pop(token, None)
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"{self.role_label.capitalize()} session expired after 30 minutes of inactivity.",
                )
            return max(1, int(self.ttl_seconds - elapsed))

    def logout(self, token: Optional[str]) -> None:
        if not token:
            return
        with self._lock:
            self._sessions.pop(token, None)

    def reset(self) -> None:
        with self._lock:
            self._sessions.clear()
            self._failed_attempts.clear()


rate_limiter = AnalyzeRateLimiter()
daily_quota_limiter = DailyGeminiQuotaLimiter()
officer_sessions = OfficerSessionManager()
_storage_instance: Optional[StorageBackend] = None


def get_storage_dep() -> StorageBackend:
    global _storage_instance
    if _storage_instance is None:
        _storage_instance = get_storage()
    return _storage_instance


def set_storage_for_testing(storage: Optional[StorageBackend]) -> None:
    global _storage_instance
    _storage_instance = storage


app = FastAPI(title="CivicScan API", version="1.0.0")

_allowed_origins_raw = (
    os.getenv("CORS_ORIGINS")
    or os.getenv("ALLOWED_ORIGINS")
    or "http://localhost:5173"
)
_allowed_origins = [origin.strip() for origin in _allowed_origins_raw.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Officer-Token"],
)


def _compute_metrics(tickets: list[dict]) -> DashboardMetrics:
    by_status: dict[str, int] = {s.value: 0 for s in TicketStatus}
    by_category: dict[str, int] = {}
    by_severity: dict[str, int] = {}
    by_department: dict[str, int] = {}
    duplicate_count = 0
    resolved_count = 0

    for t in tickets:
        st = t["status"]
        by_status[st] = by_status.get(st, 0) + 1
        cat = t["category"]
        by_category[cat] = by_category.get(cat, 0) + 1
        sev = t["severity"]
        by_severity[sev] = by_severity.get(sev, 0) + 1
        dept = t["department"]
        by_department[dept] = by_department.get(dept, 0) + 1
        if t.get("duplicate_flag"):
            duplicate_count += 1
        if st == TicketStatus.RESOLVED.value:
            resolved_count += 1

    return DashboardMetrics(
        total=len(tickets),
        by_status=by_status,
        by_category=by_category,
        by_severity=by_severity,
        by_department=by_department,
        duplicate_count=duplicate_count,
        resolved_count=resolved_count,
    )


@app.get("/health")
def health() -> dict[str, Any]:
    raw_fb = os.getenv("GROQ_FALLBACK_MODELS") or os.getenv("GEMINI_FALLBACK_MODELS") or ""
    fallbacks = [m.strip() for m in raw_fb.split(",") if m.strip()]
    if not fallbacks:
        fallbacks = [
            "meta-llama/llama-4-maverick-17b-128e-instruct",
            "qwen/qwen3.8-27b",
        ]
    primary = (
        os.getenv("GROQ_MODEL", "").strip()
        or os.getenv("GEMINI_MODEL", "").strip()
        or "meta-llama/llama-4-scout-17b-16e-instruct"
    )
    return {
        "status": "ok",
        "storage_backend": os.getenv("STORAGE_BACKEND", "local"),
        "ai_provider": "groq",
        "gemini_model": primary,
        "gemini_fallback_models": fallbacks,
        "stage1_gate_enabled": False,
        "stage1_gate_model": None,
    }


@app.get("/api/client-ip")
def get_client_ip(request: Request) -> dict[str, str]:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    real_ip = request.headers.get("x-real-ip", "").strip()
    client_host = request.client.host if request.client else ""
    ip = forwarded or real_ip or client_host or "127.0.0.1"
    if ip in ("127.0.0.1", "::1", "localhost", ""):
        try:
            resp = httpx.get("https://api.ipify.org?format=json", timeout=1.8)
            if resp.status_code == 200:
                pub = (resp.json().get("ip") or "").strip()
                if pub:
                    ip = pub
        except Exception:
            pass
    return {"ip": ip or "127.0.0.1"}


async def _read_upload_limited(upload: UploadFile, max_bytes: int, label: str) -> bytes:
    """Stream-read an UploadFile in 64KB chunks, aborting with 413 if it exceeds max_bytes."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(65536)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"{label} exceeds {max_bytes // (1024 * 1024)}MB upload limit.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


@app.post("/api/civic-bot", response_model=CivicBotResponse)
async def civic_bot_endpoint(
    payload: CivicBotRequest,
    request: Request,
) -> CivicBotResponse:
    client_ip = request.client.host if request.client else "unknown"
    rate_limiter.check_and_record(client_ip)
    return await run_in_threadpool(
        ask_civic_assistant,
        message=payload.message,
        active_tab=payload.active_tab,
        case_progress=payload.case_progress,
        history=payload.history,
    )


@app.get("/api/civic-bot/tts")
async def civic_bot_tts_endpoint(
    request: Request,
    text: str = Query(min_length=1, max_length=280),
) -> Response:
    client_ip = request.client.host if request.client else "unknown"
    rate_limiter.check_and_record(client_ip)
    try:
        wav_bytes = await run_in_threadpool(synthesize_speech_wav, text)
        return Response(
            content=wav_bytes,
            media_type="audio/wav",
            headers={"Cache-Control": "public, max-age=300"},
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Voice speech synthesis unavailable: {exc}",
        ) from exc


@app.post("/api/civic-bot/transcribe")
async def civic_bot_transcribe_endpoint(
    request: Request,
    audio: UploadFile = File(...),
) -> dict[str, str]:
    client_ip = request.client.host if request.client else "unknown"
    rate_limiter.check_and_record(client_ip)
    raw_audio = await _read_upload_limited(audio, MAX_AUDIO_BYTES, "Audio")
    try:
        transcript = await run_in_threadpool(
            transcribe_civic_bot_audio,
            audio_bytes=raw_audio,
            audio_content_type=audio.content_type,
        )
        return {"transcript": transcript}
    except AudioValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except (GeminiUnavailableError, RuntimeError, TimeoutError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Voice transcription unavailable: {exc}",
        ) from exc


@app.post("/api/validate-image", response_model=ImageValidationResult)
async def validate_image_endpoint(
    request: Request,
    photo: UploadFile = File(...),
) -> ImageValidationResult:
    client_ip = request.client.host if request.client else "unknown"
    rate_limiter.check_and_record(client_ip)
    daily_quota_limiter.check_and_record()

    raw_bytes = await _read_upload_limited(photo, MAX_IMAGE_BYTES, "Image")
    try:
        result, _, _, _ = await run_in_threadpool(
            validate_civic_image,
            raw_bytes,
            image_content_type=photo.content_type,
        )
        return result
    except ImageValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except (GeminiUnavailableError, RuntimeError, TimeoutError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Image verification check failed or timed out: {exc}",
            headers={"Retry-After": "30"},
        ) from exc


@app.post("/analyze", response_model=AnalyzeResponse)
@app.post("/api/analyze", response_model=AnalyzeResponse, include_in_schema=False)
async def analyze_endpoint(
    request: Request,
    photo: UploadFile = File(...),
    audio: Optional[UploadFile] = File(default=None),
    citizen_text: Optional[str] = Form(default=None),
    category_hint: Optional[str] = Form(default=None),
    lat: Optional[float] = Form(default=None, ge=-90.0, le=90.0),
    lng: Optional[float] = Form(default=None, ge=-180.0, le=180.0),
    readable_address: Optional[str] = Form(default=None),
    location_label: Optional[str] = Form(default=None),
    storage: StorageBackend = Depends(get_storage_dep),
) -> AnalyzeResponse:
    client_ip = request.client.host if request.client else "unknown"
    rate_limiter.check_and_record(client_ip)
    daily_quota_limiter.check_and_record()
    t_req_start = time.perf_counter()

    clean_citizen_text = citizen_text.strip() if citizen_text and citizen_text.strip() else None
    clean_category_hint = category_hint.strip() if category_hint and category_hint.strip() else None
    clean_location_label = (location_label or readable_address or "").strip() or None

    raw_bytes = await _read_upload_limited(photo, MAX_IMAGE_BYTES, "Image")
    raw_audio = await _read_upload_limited(audio, MAX_AUDIO_BYTES, "Audio") if audio is not None else None
    audio_ct = audio.content_type if audio is not None else None
    try:
        analysis, clean_bytes, mime_type, ext = await run_in_threadpool(
            analyze_civic_issue,
            raw_bytes,
            citizen_text=clean_citizen_text,
            category_hint=clean_category_hint,
            audio_bytes=raw_audio,
            audio_content_type=audio_ct,
            image_content_type=photo.content_type,
        )
    except (ImageValidationError, AudioValidationError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except (GeminiUnavailableError, RuntimeError, TimeoutError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
            headers={"Retry-After": "30"},
        ) from exc

    session_id = storage.create_session(
        analysis=analysis.model_dump(mode="json"),
        photo_bytes=clean_bytes,
        mime_type=mime_type,
        ext=ext,
        citizen_text=clean_citizen_text,
    )

    duplicates_preview: list[DuplicatePreview] = []
    spatial_checked = lat is not None and lng is not None and analysis.can_submit
    if spatial_checked:
        dups = storage.find_duplicates(
            analysis.category.value, lat, lng, location_label=clean_location_label
        )
        duplicates_preview = [DuplicatePreview(**d) for d in dups]
    possible_duplicate_of = duplicates_preview[0].ticket_id if duplicates_preview else None

    total_ms = int((time.perf_counter() - t_req_start) * 1000)
    if analysis.pipeline_trace is not None:
        trace = analysis.pipeline_trace.model_copy(
            update={
                "total_latency_ms": total_ms,
                "spatial_dedup_checked": spatial_checked,
                "nearby_duplicates_found": len(duplicates_preview),
            }
        )
    else:
        modalities = ["image"]
        if raw_audio:
            modalities.append("audio")
        if citizen_text and citizen_text.strip():
            modalities.append("text")
        decision_model = os.getenv("GEMINI_DECISION_MODEL", "").strip()
        trace = PipelineTrace(
            total_latency_ms=total_ms,
            exif_stripped=True,
            stage1_gate_model=decision_model or "none",
            stage1_status="EXECUTED" if analysis.decision_gated else ("SKIPPED" if not decision_model else "UNAVAILABLE"),
            stage1_verdict=("CIVIC_PASS" if analysis.is_civic_issue else "NOT_CIVIC")
            if analysis.decision_gated
            else ("SKIPPED" if not decision_model else "FALLBACK_USED"),
            stage1_latency_ms=0,
            stage2_triage_model=analysis.model_used or os.getenv("GEMINI_MODEL", ""),
            stage2_latency_ms=total_ms,
            modalities_used=modalities,
            department_routing_mode="deterministic_python_mapping",
            spatial_dedup_checked=spatial_checked,
            nearby_duplicates_found=len(duplicates_preview),
        )

    return AnalyzeResponse(
        session_id=session_id,
        analysis=analysis,
        duplicates_preview=duplicates_preview,
        nearby_duplicates=duplicates_preview,
        possible_duplicate_of=possible_duplicate_of,
        pipeline_trace=trace,
    )


@app.post("/complaints", response_model=Ticket, status_code=status.HTTP_201_CREATED)
def create_complaint(
    payload: CreateComplaintRequest,
    storage: StorageBackend = Depends(get_storage_dep),
) -> Ticket:
    if not payload.confirmed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Complaint submission requires confirmed=true.",
        )

    try:
        session = storage.consume_session(payload.session_id)
    except SessionNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except SessionExpiredError as exc:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail=str(exc)) from exc
    except SessionAlreadyUsedError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc

    analysis = CivicAnalysis.model_validate(session["analysis"])
    if (
        not analysis.can_submit
        or not analysis.is_civic_issue
        or not analysis.image_quality_ok
        or analysis.category == Category.NOT_CIVIC
        or analysis.confidence < 0.55
        or analysis.review_status not in (ReviewStatus.OK, ReviewStatus.CONFIRM)
    ):
        storage.release_session(payload.session_id)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Image validation failed or analysis status '{analysis.review_status.value}' cannot be submitted.",
        )

    try:
        dups = storage.find_duplicates(
            analysis.category.value,
            payload.lat,
            payload.lng,
            location_label=payload.readable_address,
        )
        possible_ids = [d["ticket_id"] for d in dups]
        possible_duplicate_of = possible_ids[0] if possible_ids else None
        now_iso = datetime.now(timezone.utc).isoformat()
        photo_bytes = base64.b64decode(session["photo_b64"])

        ticket_data = {
            "category": analysis.category.value,
            "severity": analysis.severity.value,
            "department": analysis.department,
            "summary_en": analysis.summary_en,
            "detected_language": analysis.detected_language.value,
            "review_status": analysis.review_status.value,
            "confidence": analysis.confidence,
            "status": TicketStatus.UNDER_REVIEW.value,
            "ward": "Unassigned",
            "is_sample": False,
            "lat": payload.lat,
            "lng": payload.lng,
            "location_source": payload.location_source,
            "readable_address": payload.readable_address,
            "citizen_text": session.get("citizen_text"),
            "duplicate_flag": len(possible_ids) > 0,
            "possible_duplicate_of": possible_duplicate_of,
            "possible_duplicate_ids": possible_ids,
            "created_at": now_iso,
            "updated_at": now_iso,
            "resolved_at": None,
            "status_history": [
                {
                    "previous_status": None,
                    "new_status": TicketStatus.UNDER_REVIEW.value,
                    "changed_at": now_iso,
                    "reason": "Citizen report submitted",
                    "after_image_url": None,
                }
            ],
        }
        created = storage.create_ticket(ticket_data, photo_bytes=photo_bytes, ext=session["ext"])
    except Exception:
        storage.release_session(payload.session_id)
        raise
    return Ticket.model_validate(created)


@app.get("/complaints", response_model=TicketListResponse)
def list_complaints(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    ticket_status: Optional[TicketStatus] = Query(default=None, alias="status"),
    category: Optional[Category] = Query(default=None),
    ward: Optional[str] = Query(default=None),
    is_sample: Optional[bool] = Query(default=None),
    storage: StorageBackend = Depends(get_storage_dep),
) -> TicketListResponse:
    items, total = storage.list_tickets(
        limit=limit,
        offset=offset,
        status=ticket_status.value if ticket_status else None,
        category=category.value if category else None,
        ward=ward,
        is_sample=is_sample,
    )
    return TicketListResponse(
        items=[Ticket.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@app.get("/complaints/{ticket_id}", response_model=Ticket)
def get_complaint(
    ticket_id: str,
    storage: StorageBackend = Depends(get_storage_dep),
) -> Ticket:
    ticket = storage.get_ticket(ticket_id)
    if ticket is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found.")
    return Ticket.model_validate(ticket)


@app.get("/complaints/{ticket_id}/photo")
def get_complaint_photo(
    ticket_id: str,
    storage: StorageBackend = Depends(get_storage_dep),
) -> Response:
    result = storage.get_photo(ticket_id)
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Photo not found.")
    photo_bytes, mime_type = result
    return Response(content=photo_bytes, media_type=mime_type)


def _extract_officer_token(
    authorization: Optional[str],
    x_officer_token: Optional[str],
) -> Optional[str]:
    if x_officer_token and x_officer_token.strip():
        return x_officer_token.strip()
    if authorization and authorization.lower().startswith("bearer "):
        tok = authorization[7:].strip()
        if tok:
            return tok
    return None


def _require_officer_session(
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
    x_officer_token: Optional[str] = Header(default=None, alias="X-Officer-Token"),
) -> str:
    token = _extract_officer_token(authorization, x_officer_token)
    return officer_sessions.validate_and_touch(token)


@app.post("/api/officer/login", response_model=OfficerLoginResponse)
def officer_login(
    request: Request,
    payload: OfficerLoginRequest,
) -> OfficerLoginResponse:
    client_ip = request.client.host if request.client else "unknown"
    token, expires_in = officer_sessions.login(payload.key, client_ip)
    return OfficerLoginResponse(token=token, expires_in_seconds=expires_in)


@app.post("/api/officer/logout")
def officer_logout(
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
    x_officer_token: Optional[str] = Header(default=None, alias="X-Officer-Token"),
) -> dict[str, str]:
    token = _extract_officer_token(authorization, x_officer_token)
    officer_sessions.logout(token)
    return {"status": "locked"}


@app.get("/api/officer/session")
def officer_session_status(
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
    x_officer_token: Optional[str] = Header(default=None, alias="X-Officer-Token"),
) -> dict[str, Any]:
    token = _extract_officer_token(authorization, x_officer_token)
    remaining = officer_sessions.get_remaining_seconds(token)
    return {"authenticated": True, "expires_in_seconds": remaining}


@app.get("/complaints/{ticket_id}/after-photo")
def get_complaint_after_photo(
    ticket_id: str,
    file: Optional[str] = Query(default=None),
    storage: StorageBackend = Depends(get_storage_dep),
) -> Response:
    result = storage.get_after_photo(ticket_id, file_name=file)
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="After photo not found.")
    photo_bytes, mime_type = result
    return Response(content=photo_bytes, media_type=mime_type)


def _ensure_resolvable(ticket: dict[str, Any], confirmed: bool) -> None:
    if ticket.get("status") == TicketStatus.RESOLVED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ticket is already RESOLVED.",
        )
    if not confirmed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Officer confirmation is required to mark this report as Resolved.",
        )
    if (
        not ticket.get("after_image_url")
        or ticket.get("verification_verdict") != VerificationVerdict.VERIFIED_FIXED.value
        or float(ticket.get("verification_confidence") or 0.0) < 0.55
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A verified clean/repaired after photo is required before marking this report as Resolved.",
        )


@app.patch("/complaints/{ticket_id}/status", response_model=Ticket)
def update_complaint_status(
    ticket_id: str,
    payload: UpdateStatusRequest,
    _session_token: str = Depends(_require_officer_session),
    storage: StorageBackend = Depends(get_storage_dep),
) -> Ticket:
    ticket = storage.get_ticket(ticket_id)
    if ticket is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found.")

    if payload.status == TicketStatus.RESOLVED:
        _ensure_resolvable(ticket, payload.confirmed)
        reason = (payload.reason or "Officer confirmed after-photo resolution").strip()
    elif (
        ticket.get("status") == TicketStatus.RESOLVED.value
        and payload.status == TicketStatus.UNDER_REVIEW
    ):
        reason = (payload.reason or "").strip()
        if not reason:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Reason is required to reopen a resolved report.",
            )
    else:
        reason = (payload.reason or f"Status updated to {payload.status.value}").strip()

    try:
        updated = storage.update_ticket_status(ticket_id, payload.status.value, reason=reason)
    except InvalidStatusTransition as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found.")
    return Ticket.model_validate(updated)


@app.post("/api/reports/{report_id}/verify-resolution", response_model=Ticket)
async def verify_resolution_endpoint(
    report_id: str,
    after_image: UploadFile = File(...),
    _session_token: str = Depends(_require_officer_session),
    storage: StorageBackend = Depends(get_storage_dep),
) -> Any:
    ticket = storage.get_ticket(report_id)
    if ticket is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found.")
    if ticket.get("status") == TicketStatus.RESOLVED.value:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Report is already resolved.")

    before_photo = storage.get_photo(report_id)
    if before_photo is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No photo available for this report.",
        )
    before_bytes, before_mime = before_photo

    raw_after = await _read_upload_limited(after_image, MAX_IMAGE_BYTES, "After image")
    try:
        after_bytes, after_mime, after_ext = validate_and_strip_image(
            raw_after, declared_content_type=after_image.content_type
        )
    except ImageValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    daily_quota_limiter.check_and_record()

    try:
        verification, _ = await run_in_threadpool(
            verify_resolution_with_gemini,
            before_bytes=before_bytes,
            before_mime=before_mime,
            after_bytes=after_bytes,
            after_mime=after_mime,
            issue_summary=ticket.get("summary_en", ""),
        )
    except (GeminiUnavailableError, RuntimeError, TimeoutError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"After-photo check failed or timed out: {exc}",
            headers={"Retry-After": "30"},
        ) from exc

    if verification.verdict != VerificationVerdict.VERIFIED_FIXED or verification.confidence < 0.55:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={
                "detail": verification.summary,
                "verdict": verification.verdict.value,
                "confidence": verification.confidence,
            },
        )

    updated = storage.save_resolution_verification(
        ticket_id=report_id,
        after_bytes=after_bytes,
        ext=after_ext,
        verdict=verification.verdict.value,
        confidence=verification.confidence,
        summary=verification.summary,
    )
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found.")
    return Ticket.model_validate(updated)


@app.post("/api/reports/{report_id}/resolve", response_model=Ticket)
def resolve_report_endpoint(
    report_id: str,
    payload: ResolveReportRequest,
    _session_token: str = Depends(_require_officer_session),
    storage: StorageBackend = Depends(get_storage_dep),
) -> Ticket:
    ticket = storage.get_ticket(report_id)
    if ticket is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found.")

    _ensure_resolvable(ticket, payload.confirmed)

    try:
        updated = storage.update_ticket_status(
            report_id,
            TicketStatus.RESOLVED.value,
            reason="Officer confirmed after-photo resolution",
        )
    except InvalidStatusTransition as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found.")
    return Ticket.model_validate(updated)


@app.post("/api/reports/{report_id}/reopen", response_model=Ticket)
def reopen_report_endpoint(
    report_id: str,
    payload: ReopenReportRequest,
    _session_token: str = Depends(_require_officer_session),
    storage: StorageBackend = Depends(get_storage_dep),
) -> Ticket:
    ticket = storage.get_ticket(report_id)
    if ticket is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found.")
    if ticket.get("status") != TicketStatus.RESOLVED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only resolved reports can be reopened to Under Review.",
        )

    try:
        updated = storage.update_ticket_status(
            report_id,
            TicketStatus.UNDER_REVIEW.value,
            reason=payload.reason,
        )
    except InvalidStatusTransition as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    if updated is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found.")
    return Ticket.model_validate(updated)


@app.get("/dashboard/summary", response_model=DashboardSummary)
def dashboard_summary(
    storage: StorageBackend = Depends(get_storage_dep),
) -> DashboardSummary:
    real_tickets, _ = storage.list_tickets(limit=10000, offset=0, is_sample=False)
    sample_tickets, _ = storage.list_tickets(limit=10000, offset=0, is_sample=True)
    return DashboardSummary(
        real=_compute_metrics(real_tickets),
        sample=_compute_metrics(sample_tickets),
    )


_API_RESERVED_PREFIXES = ("api", "health", "analyze", "complaints", "dashboard", "docs", "redoc", "openapi.json")


def resolve_static_dir() -> Optional[Path]:
    """Resolve the built frontend static directory from STATIC_DIR or standard local paths."""
    env_dir = os.getenv("STATIC_DIR")
    candidates = [
        Path(env_dir) if env_dir else None,
        Path(__file__).resolve().parent.parent / "static",
        Path(__file__).resolve().parent.parent.parent / "frontend" / "dist",
    ]
    for candidate in candidates:
        if candidate and candidate.is_dir() and (candidate / "index.html").is_file():
            return candidate.resolve()
    return None


def mount_spa(target_app: FastAPI, static_dir: Path) -> None:
    """Mount built frontend assets and register SPA fallback without shadowing API/doc routes."""
    resolved_root = static_dir.resolve()
    assets_dir = resolved_root / "assets"
    if assets_dir.is_dir():
        target_app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="spa-assets")

    @target_app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str) -> FileResponse:
        clean_path = full_path.lstrip("/")
        first_segment = clean_path.split("/", 1)[0]
        if first_segment in _API_RESERVED_PREFIXES:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")

        if clean_path:
            candidate = (resolved_root / clean_path).resolve()
            if candidate.is_relative_to(resolved_root) and candidate.is_file():
                return FileResponse(candidate)

        return FileResponse(
            resolved_root / "index.html",
            headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
        )


_static_dir = resolve_static_dir()
if _static_dir is not None:
    mount_spa(app, _static_dir)

from __future__ import annotations

from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field, field_validator


class Category(str, Enum):
    POTHOLE = "POTHOLE"
    GARBAGE = "GARBAGE"
    WATER_LEAK = "WATER_LEAK"
    STREETLIGHT = "STREETLIGHT"
    DRAINAGE = "DRAINAGE"
    OTHER_CIVIC = "OTHER_CIVIC"
    NOT_CIVIC = "NOT_CIVIC"


class Severity(str, Enum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"


class Language(str, Enum):
    KN = "kn"
    HI = "hi"
    TA = "ta"
    EN = "en"
    OTHER = "other"


class ReviewStatus(str, Enum):
    OK = "OK"
    CONFIRM = "CONFIRM"
    MANUAL_REVIEW = "MANUAL_REVIEW"
    NOT_CIVIC = "NOT_CIVIC"
    RETAKE_PHOTO = "RETAKE_PHOTO"


class TicketStatus(str, Enum):
    SUBMITTED = "SUBMITTED"
    UNDER_REVIEW = "UNDER_REVIEW"
    RESOLVED = "RESOLVED"


class VerificationVerdict(str, Enum):
    VERIFIED_FIXED = "VERIFIED_FIXED"
    PARTIAL_FIX = "PARTIAL_FIX"
    UNRELATED_PHOTO = "UNRELATED_PHOTO"


class ResolutionVerificationOutput(BaseModel):
    verdict: VerificationVerdict
    confidence: float = Field(ge=0.0, le=1.0)
    summary: str


class ImageValidationResult(BaseModel):
    is_civic_issue: bool
    category: Optional[str] = None
    confidence: float = Field(ge=0.0, le=1.0)
    reason: str


class GeminiOutput(BaseModel):
    is_civic_issue: bool
    category: Category
    severity: Severity
    severity_reason: str = ""
    confidence: float = Field(ge=0.0, le=1.0)
    image_quality_ok: bool
    summary_en: str
    detected_language: Language
    voice_transcript: Optional[str] = None
    retake_reason: Optional[str] = None


class PipelineTrace(BaseModel):
    total_latency_ms: int
    exif_stripped: bool = True
    stage1_gate_model: str
    stage1_status: str = "SKIPPED"
    stage1_verdict: str
    stage1_latency_ms: int
    stage2_triage_model: str
    stage2_latency_ms: int
    modalities_used: list[str] = Field(default_factory=list)
    department_routing_mode: str = "deterministic_python_mapping"
    spatial_dedup_checked: bool = True
    nearby_duplicates_found: int = 0


class CivicAnalysis(BaseModel):
    is_civic_issue: bool
    category: Category
    severity: Severity
    severity_reason: str = ""
    department: str
    confidence: float = Field(ge=0.0, le=1.0)
    image_quality_ok: bool
    review_status: ReviewStatus
    can_submit: bool
    summary_en: str
    detected_language: Language
    voice_transcript: Optional[str] = None
    retake_reason: Optional[str] = None
    decision_gated: bool = False
    model_used: str = ""
    pipeline_trace: Optional[PipelineTrace] = Field(default=None, exclude=True)


class DuplicatePreview(BaseModel):
    ticket_id: str
    category: Category
    status: TicketStatus
    distance_m: float
    readable_address: str
    created_at: str


class AnalyzeResponse(BaseModel):
    session_id: str
    analysis: CivicAnalysis
    duplicates_preview: list[DuplicatePreview] = Field(default_factory=list)
    nearby_duplicates: list[DuplicatePreview] = Field(default_factory=list)
    possible_duplicate_of: Optional[str] = None
    pipeline_trace: Optional[PipelineTrace] = None


class CreateComplaintRequest(BaseModel):
    session_id: str
    confirmed: bool
    lat: float = Field(ge=-90.0, le=90.0)
    lng: float = Field(ge=-180.0, le=180.0)
    location_source: str = Field(min_length=1, max_length=64)
    readable_address: str = Field(min_length=1, max_length=200)

    @field_validator("location_source", "readable_address")
    @classmethod
    def _strip_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Field cannot be blank or whitespace only.")
        return cleaned


class StatusHistoryEntry(BaseModel):
    previous_status: Optional[str] = None
    new_status: str
    changed_at: str
    reason: str = ""
    after_image_url: Optional[str] = None


class Ticket(BaseModel):
    ticket_id: str
    category: Category
    severity: Severity
    department: str
    summary_en: str
    detected_language: Language
    review_status: ReviewStatus
    confidence: float
    status: TicketStatus
    ward: str
    is_sample: bool
    lat: float
    lng: float
    location_source: str
    readable_address: str
    citizen_text: Optional[str] = None
    photo_url: Optional[str] = None
    duplicate_flag: bool = False
    possible_duplicate_of: Optional[str] = None
    possible_duplicate_ids: list[str] = Field(default_factory=list)
    created_at: str
    updated_at: str
    resolved_at: Optional[str] = None
    after_image_url: Optional[str] = None
    verification_verdict: Optional[VerificationVerdict] = None
    verification_confidence: Optional[float] = None
    verification_summary: Optional[str] = None
    status_history: list[StatusHistoryEntry] = Field(default_factory=list)


class TicketListResponse(BaseModel):
    items: list[Ticket]
    total: int
    limit: int
    offset: int


class UpdateStatusRequest(BaseModel):
    status: TicketStatus
    confirmed: bool = False
    reason: Optional[str] = Field(default=None, max_length=500)


class ResolveReportRequest(BaseModel):
    confirmed: bool


class ReopenReportRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=500)

    @field_validator("reason")
    @classmethod
    def _strip_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Reason is required to reopen a resolved report.")
        return cleaned


class OfficerLoginRequest(BaseModel):
    key: str = Field(min_length=1, max_length=128)


class OfficerLoginResponse(BaseModel):
    token: str
    expires_in_seconds: int


class DashboardMetrics(BaseModel):
    total: int
    by_status: dict[str, int]
    by_category: dict[str, int]
    by_severity: dict[str, int]
    by_department: dict[str, int]
    duplicate_count: int
    resolved_count: int


class DashboardSummary(BaseModel):
    real: DashboardMetrics
    sample: DashboardMetrics


class CivicBotTurn(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    text: str = Field(min_length=1, max_length=1000)


class CivicBotCaseProgress(BaseModel):
    has_photo: bool = False
    has_location: bool = False
    has_voice_or_note: bool = False
    has_brief: bool = False


class CivicBotRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    active_tab: str = Field(default="report", max_length=32)
    case_progress: Optional[CivicBotCaseProgress] = None
    history: list[CivicBotTurn] = Field(default_factory=list, max_length=12)

    @field_validator("message")
    @classmethod
    def _clean_message(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Please enter a question for Civic.")
        return cleaned


class CivicBotResponse(BaseModel):
    reply: str
    suggested_tab: Optional[str] = None
    suggested_step: Optional[str] = None
    source: str = "groq"

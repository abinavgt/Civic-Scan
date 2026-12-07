export type Category =
  | 'POTHOLE'
  | 'GARBAGE'
  | 'WATER_LEAK'
  | 'STREETLIGHT'
  | 'DRAINAGE'
  | 'OTHER_CIVIC'
  | 'NOT_CIVIC';

export type Severity = 'LOW' | 'MEDIUM' | 'HIGH';

export type Language = 'kn' | 'hi' | 'ta' | 'en' | 'other';

export type ReviewStatus =
  | 'OK'
  | 'CONFIRM'
  | 'MANUAL_REVIEW'
  | 'NOT_CIVIC'
  | 'RETAKE_PHOTO';

export type TicketStatus = 'SUBMITTED' | 'UNDER_REVIEW' | 'RESOLVED';

export type VerificationVerdict = 'VERIFIED_FIXED' | 'PARTIAL_FIX' | 'UNRELATED_PHOTO';

export interface ImageValidationResult {
  is_civic_issue: boolean;
  category: string | null;
  confidence: number;
  reason: string;
}

export interface CivicAnalysis {
  is_civic_issue: boolean;
  category: Category;
  severity: Severity;
  severity_reason?: string;
  department: string;
  confidence: number;
  image_quality_ok: boolean;
  review_status: ReviewStatus;
  can_submit: boolean;
  summary_en: string;
  detected_language: Language;
  voice_transcript?: string | null;
  retake_reason: string | null;
  decision_gated: boolean;
  model_used: string;
}

export interface DuplicatePreview {
  ticket_id: string;
  category: Category;
  status: TicketStatus;
  distance_m: number;
  readable_address: string;
  created_at: string;
}

export interface PipelineTrace {
  total_latency_ms: number;
  exif_stripped: boolean;
  stage1_gate_model: string;
  stage1_status?: string;
  stage1_verdict: string;
  stage1_latency_ms: number;
  stage2_triage_model: string;
  stage2_latency_ms: number;
  modalities_used: string[];
  department_routing_mode?: string;
  spatial_dedup_checked: boolean;
  nearby_duplicates_found: number;
}

export interface HealthInfo {
  status: string;
  storage_backend: string;
  gemini_model: string;
  gemini_fallback_models: string[];
  stage1_gate_enabled: boolean;
  stage1_gate_model: string | null;
}

export interface AnalyzeResponse {
  session_id: string;
  analysis: CivicAnalysis;
  duplicates_preview: DuplicatePreview[];
  nearby_duplicates?: DuplicatePreview[];
  possible_duplicate_of?: string | null;
  pipeline_trace?: PipelineTrace | null;
}

export interface CreateComplaintPayload {
  session_id: string;
  confirmed: boolean;
  lat: number;
  lng: number;
  location_source: 'GPS' | 'MAP_PIN' | 'SAMPLE_PRESET' | 'MANUAL';
  readable_address: string;
}

export interface StatusHistoryEntry {
  previous_status: string | null;
  new_status: string;
  changed_at: string;
  reason: string;
  after_image_url?: string | null;
}

export interface OfficerLoginResponse {
  token: string;
  expires_in_seconds: number;
}

export interface Ticket {
  ticket_id: string;
  category: Category;
  severity: Severity;
  department: string;
  summary_en: string;
  detected_language: Language;
  review_status: ReviewStatus;
  confidence: number;
  status: TicketStatus;
  ward: string;
  is_sample: boolean;
  lat: number;
  lng: number;
  location_source: string;
  readable_address: string;
  citizen_text: string | null;
  photo_url: string | null;
  duplicate_flag: boolean;
  possible_duplicate_of?: string | null;
  possible_duplicate_ids: string[];
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  after_image_url?: string | null;
  verification_verdict?: VerificationVerdict | null;
  verification_confidence?: number | null;
  verification_summary?: string | null;
  status_history?: StatusHistoryEntry[];
}

export interface TicketListResponse {
  items: Ticket[];
  total: int_or_number;
  limit: number;
  offset: number;
}

type int_or_number = number;

export interface DashboardMetrics {
  total: number;
  by_status: Record<string, number>;
  by_category: Record<string, number>;
  by_severity: Record<string, number>;
  by_department: Record<string, number>;
  duplicate_count: number;
  resolved_count: number;
}

export interface DashboardSummary {
  real: DashboardMetrics;
  sample: DashboardMetrics;
}

export const CATEGORY_LABELS: Record<Category, string> = {
  POTHOLE: 'Pothole / Road Damage',
  GARBAGE: 'Garbage / Waste Dump',
  WATER_LEAK: 'Water Leak / Burst Pipe',
  STREETLIGHT: 'Streetlight Outage',
  DRAINAGE: 'Drainage / Waterlogging',
  OTHER_CIVIC: 'Other Civic Hazard',
  NOT_CIVIC: 'Not a Civic Issue',
};

export const LANGUAGE_LABELS: Record<Language, string> = {
  kn: 'Kannada (kn)',
  hi: 'Hindi (hi)',
  ta: 'Tamil (ta)',
  en: 'English (en)',
  other: 'Other',
};

export type AppTab = 'report' | 'feed' | 'dashboard' | 'triage';

export type CivicStepKey = 'photo' | 'location' | 'voice' | 'confirm';

export interface ReportCaseProgress {
  hasPhoto: boolean;
  hasLocation: boolean;
  hasVoiceOrNote: boolean;
  hasBrief: boolean;
  submitted: boolean;
}

export interface CivicBotTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface CivicBotResponse {
  reply: string;
  suggested_tab: AppTab | null;
  suggested_step: CivicStepKey | null;
  source: string;
}

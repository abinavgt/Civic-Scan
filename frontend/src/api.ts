import type {
  AnalyzeResponse,
  AppTab,
  Category,
  CivicBotResponse,
  CivicBotTurn,
  CreateComplaintPayload,
  DashboardSummary,
  HealthInfo,
  ImageValidationResult,
  OfficerLoginResponse,
  ReportCaseProgress,
  Ticket,
  TicketListResponse,
  TicketStatus,
} from './types';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.PROD ? '' : 'http://localhost:8000')
).replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as {
      detail?: string | Array<{ loc?: Array<string | number>; msg?: string }>;
    };
    if (typeof data.detail === 'string' && data.detail.trim()) {
      return data.detail;
    }
    if (Array.isArray(data.detail) && data.detail.length > 0) {
      return data.detail
        .map((item) => {
          const field = item.loc?.slice(-1)[0];
          return field ? `${String(field)}: ${item.msg || 'Invalid value'}` : item.msg || 'Invalid input';
        })
        .join('; ');
    }
  } catch {
    // ignore JSON parse failure
  }
  return `Request failed (${res.status})`;
}

export async function validateImage(photo: File, timeoutMs = 65_000): Promise<ImageValidationResult> {
  const formData = new FormData();
  formData.append('photo', photo);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE_URL}/api/validate-image`, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new ApiError(await parseError(res), res.status);
    }
    return (await res.json()) as ImageValidationResult;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Image verification timed out. Please retry.', 504);
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function analyzeEvidence(formData: FormData): Promise<AnalyzeResponse> {
  const res = await fetch(`${API_BASE_URL}/analyze`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status);
  }
  return (await res.json()) as AnalyzeResponse;
}

export async function createComplaint(payload: CreateComplaintPayload): Promise<Ticket> {
  const res = await fetch(`${API_BASE_URL}/complaints`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status);
  }
  return (await res.json()) as Ticket;
}

export async function listComplaints(params?: {
  limit?: number;
  offset?: number;
  status?: TicketStatus | '';
  category?: Category | '';
  is_sample?: boolean | null;
}): Promise<TicketListResponse> {
  const query = new URLSearchParams();
  if (params?.limit !== undefined) query.set('limit', String(params.limit));
  if (params?.offset !== undefined) query.set('offset', String(params.offset));
  if (params?.status) query.set('status', params.status);
  if (params?.category) query.set('category', params.category);
  if (params?.is_sample !== null && params?.is_sample !== undefined) {
    query.set('is_sample', String(params.is_sample));
  }
  const qs = query.toString();
  const res = await fetch(`${API_BASE_URL}/complaints${qs ? `?${qs}` : ''}`);
  if (!res.ok) {
    throw new Error(await parseError(res));
  }
  return (await res.json()) as TicketListResponse;
}

export async function getComplaint(ticketId: string): Promise<Ticket> {
  const res = await fetch(`${API_BASE_URL}/complaints/${encodeURIComponent(ticketId)}`);
  if (!res.ok) {
    throw new Error(await parseError(res));
  }
  return (await res.json()) as Ticket;
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const res = await fetch(`${API_BASE_URL}/dashboard/summary`);
  if (!res.ok) {
    throw new Error(await parseError(res));
  }
  return (await res.json()) as DashboardSummary;
}

export async function getHealth(): Promise<HealthInfo> {
  const res = await fetch(`${API_BASE_URL}/health`);
  if (!res.ok) {
    throw new Error(await parseError(res));
  }
  return (await res.json()) as HealthInfo;
}

export async function getClientIp(): Promise<string> {
  const res = await fetch(`${API_BASE_URL}/api/client-ip`);
  if (!res.ok) {
    throw new Error(await parseError(res));
  }
  const data = (await res.json()) as { ip?: string };
  return (data.ip || '').trim() || '127.0.0.1';
}

export async function officerLogin(key: string): Promise<OfficerLoginResponse> {
  const res = await fetch(`${API_BASE_URL}/api/officer/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key }),
  });
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status);
  }
  return (await res.json()) as OfficerLoginResponse;
}

export async function officerLogout(sessionToken: string): Promise<void> {
  await fetch(`${API_BASE_URL}/api/officer/logout`, {
    method: 'POST',
    headers: { 'X-Officer-Token': sessionToken },
  }).catch(() => undefined);
}

export async function updateComplaintStatus(
  ticketId: string,
  status: TicketStatus,
  sessionToken: string,
  reason?: string,
): Promise<Ticket> {
  const res = await fetch(`${API_BASE_URL}/complaints/${encodeURIComponent(ticketId)}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-Officer-Token': sessionToken,
    },
    body: JSON.stringify({ status, reason }),
  });
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status);
  }
  return (await res.json()) as Ticket;
}

export async function verifyResolution(
  reportId: string,
  afterImage: File,
  sessionToken: string,
  timeoutMs = 65_000,
): Promise<Ticket> {
  const formData = new FormData();
  formData.append('after_image', afterImage);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/reports/${encodeURIComponent(reportId)}/verify-resolution`,
      {
        method: 'POST',
        headers: {
          'X-Officer-Token': sessionToken,
        },
        body: formData,
        signal: controller.signal,
      },
    );
    if (!res.ok) {
      throw new ApiError(await parseError(res), res.status);
    }
    return (await res.json()) as Ticket;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('After-photo verification timed out. Please retry.', 504);
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function resolveReport(reportId: string, sessionToken: string): Promise<Ticket> {
  const res = await fetch(
    `${API_BASE_URL}/api/reports/${encodeURIComponent(reportId)}/resolve`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Officer-Token': sessionToken,
      },
      body: JSON.stringify({ confirmed: true }),
    },
  );
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status);
  }
  return (await res.json()) as Ticket;
}

export async function reopenReport(
  reportId: string,
  reason: string,
  sessionToken: string,
): Promise<Ticket> {
  const res = await fetch(
    `${API_BASE_URL}/api/reports/${encodeURIComponent(reportId)}/reopen`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Officer-Token': sessionToken,
      },
      body: JSON.stringify({ reason }),
    },
  );
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status);
  }
  return (await res.json()) as Ticket;
}

export function getPhotoUrl(photoPath: string | null): string | null {
  if (!photoPath) return null;
  if (photoPath.startsWith('http://') || photoPath.startsWith('https://')) {
    return photoPath;
  }
  return `${API_BASE_URL}${photoPath}`;
}

export async function askCivicBot(params: {
  message: string;
  activeTab: AppTab;
  caseProgress: ReportCaseProgress;
  history: CivicBotTurn[];
}): Promise<CivicBotResponse> {
  const res = await fetch(`${API_BASE_URL}/api/civic-bot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: params.message,
      active_tab: params.activeTab,
      case_progress: {
        has_photo: params.caseProgress.hasPhoto,
        has_location: params.caseProgress.hasLocation,
        has_voice_or_note: params.caseProgress.hasVoiceOrNote,
        has_brief: params.caseProgress.hasBrief,
      },
      history: params.history.slice(-10),
    }),
  });
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status);
  }
  return (await res.json()) as CivicBotResponse;
}

export function getCivicBotTtsUrl(text: string): string {
  return `${API_BASE_URL}/api/civic-bot/tts?text=${encodeURIComponent(text)}`;
}

export async function transcribeCivicBotAudio(audioBlob: Blob): Promise<string> {
  const formData = new FormData();
  const mime = audioBlob.type || 'audio/webm';
  const ext = mime.includes('mp4')
    ? 'm4a'
    : mime.includes('ogg')
      ? 'ogg'
      : mime.includes('wav')
        ? 'wav'
        : 'webm';
  formData.append('audio', audioBlob, `civic-question.${ext}`);
  const res = await fetch(`${API_BASE_URL}/api/civic-bot/transcribe`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status);
  }
  const data = (await res.json()) as { transcript?: string };
  return (data.transcript || '').trim();
}

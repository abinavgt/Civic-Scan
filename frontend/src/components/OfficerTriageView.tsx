import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react';
import {
  ApiError,
  getComplaint,
  getPhotoUrl,
  officerLogin,
  officerLogout,
  reopenReport,
  resolveReport,
  updateComplaintStatus,
  verifyResolution,
} from '../api';
import { CATEGORY_LABELS, type Ticket } from '../types';
import { SampleBadge, SeverityBadge, StatusBadge, VerificationBadge } from './Badges';

const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;

interface OfficerTriageViewProps {
  tickets: Ticket[];
  onUpdated: (updated: Ticket) => void;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function OfficerTriageView({ tickets, onUpdated }: OfficerTriageViewProps) {
  // Officer key & short-lived session token stay strictly in React memory (never browser storage)
  const [officerKey, setOfficerKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Read-only Field Verification workspace state for a single selected report
  const [loadedTicket, setLoadedTicket] = useState<Ticket | null>(null);
  const [loadingTicketId, setLoadingTicketId] = useState<string | null>(null);
  const [beforeImgFailed, setBeforeImgFailed] = useState(false);
  const [afterPreviewUrl, setAfterPreviewUrl] = useState<string | null>(null);
  const [verifyingAfter, setVerifyingAfter] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [officerNotes, setOfficerNotes] = useState('');
  const [confirmResolved, setConfirmResolved] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopening, setReopening] = useState(false);

  const afterPreviewRef = useRef<string | null>(null);
  const afterFileInputRef = useRef<HTMLInputElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inactivityTimerRef = useRef<number | null>(null);
  const sessionTokenRef = useRef<string | null>(null);
  sessionTokenRef.current = sessionToken;

  const isAuthorized = Boolean(sessionToken);

  const replaceAfterPreview = (nextUrl: string | null) => {
    if (afterPreviewRef.current) {
      URL.revokeObjectURL(afterPreviewRef.current);
    }
    afterPreviewRef.current = nextUrl;
    setAfterPreviewUrl(nextUrl);
  };

  useEffect(() => {
    return () => {
      if (afterPreviewRef.current) {
        URL.revokeObjectURL(afterPreviewRef.current);
        afterPreviewRef.current = null;
      }
    };
  }, []);

  const clearVerificationWorkspace = () => {
    replaceAfterPreview(null);
    setBeforeImgFailed(false);
    setVerifyingAfter(false);
    setVerificationError(null);
    setOfficerNotes('');
    setConfirmResolved(false);
    setResolving(false);
    setReopenReason('');
    setReopening(false);
    if (afterFileInputRef.current) {
      afterFileInputRef.current.value = '';
    }
  };

  const handleLock = useCallback((expiredMsg?: string) => {
    const active = sessionTokenRef.current;
    if (inactivityTimerRef.current !== null) {
      window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
    if (active) {
      void officerLogout(active);
    }
    setSessionToken(null);
    setOfficerKey('');
    setShowKey(false);
    setConfirmResolved(false);
    setReopenReason('');
    if (expiredMsg) {
      setAuthError(expiredMsg);
      setFeedback({ type: 'err', msg: expiredMsg });
    } else {
      setAuthError(null);
      setFeedback({ type: 'ok', msg: 'Officer session locked.' });
    }
  }, []);

  const resetInactivityTimer = useCallback(() => {
    if (!sessionTokenRef.current) return;
    if (inactivityTimerRef.current !== null) {
      window.clearTimeout(inactivityTimerRef.current);
    }
    inactivityTimerRef.current = window.setTimeout(() => {
      handleLock('Officer session expired after 30 minutes of inactivity.');
    }, INACTIVITY_TIMEOUT_MS);
  }, [handleLock]);

  useEffect(() => {
    if (!sessionToken) {
      if (inactivityTimerRef.current !== null) {
        window.clearTimeout(inactivityTimerRef.current);
        inactivityTimerRef.current = null;
      }
      return;
    }
    resetInactivityTimer();
    const events: (keyof WindowEventMap)[] = ['mousemove', 'keydown', 'click', 'scroll'];
    const onActivity = () => resetInactivityTimer();
    for (const ev of events) {
      window.addEventListener(ev, onActivity, { passive: true });
    }
    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, onActivity);
      }
      if (inactivityTimerRef.current !== null) {
        window.clearTimeout(inactivityTimerRef.current);
        inactivityTimerRef.current = null;
      }
    };
  }, [sessionToken, resetInactivityTimer]);

  const handleUnlockSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!officerKey.trim()) {
      setAuthError('Enter officer key to update status.');
      return;
    }
    setAuthError(null);
    setFeedback(null);
    setUnlocking(true);
    try {
      const res = await officerLogin(officerKey.trim());
      setSessionToken(res.token);
      setOfficerKey('');
      setShowKey(false);
      setFeedback({ type: 'ok', msg: 'Officer access unlocked.' });
    } catch (err) {
      setSessionToken(null);
      setAuthError(err instanceof Error ? err.message : 'Invalid officer key.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleAuthFailureIf401 = (err: unknown): boolean => {
    if (err instanceof ApiError && err.status === 401) {
      handleLock(err.message || 'Officer session expired. Enter officer key again.');
      return true;
    }
    return false;
  };

  const handleLoadFieldVerification = async (ticket: Ticket) => {
    clearVerificationWorkspace();
    setFeedback(null);
    setLoadingTicketId(ticket.ticket_id);
    try {
      const fresh = await getComplaint(ticket.ticket_id);
      if (fresh.ticket_id !== ticket.ticket_id) {
        throw new Error('Loaded report ID mismatch.');
      }
      setLoadedTicket(fresh);
      window.setTimeout(() => {
        panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Unable to load report details.',
      });
    } finally {
      setLoadingTicketId(null);
    }
  };

  const handleCloseFieldVerification = () => {
    clearVerificationWorkspace();
    setLoadedTicket(null);
  };

  const handleMoveToUnderReview = async (ticket: Ticket) => {
    if (!sessionToken) {
      setFeedback({ type: 'err', msg: 'Enter officer key to update status.' });
      return;
    }
    resetInactivityTimer();
    setFeedback(null);
    setSavingId(ticket.ticket_id);
    try {
      const updated = await updateComplaintStatus(ticket.ticket_id, 'UNDER_REVIEW', sessionToken);
      onUpdated(updated);
      if (loadedTicket?.ticket_id === updated.ticket_id) {
        setLoadedTicket(updated);
      }
      setFeedback({
        type: 'ok',
        msg: `${updated.ticket_id} moved to UNDER REVIEW.`,
      });
    } catch (err) {
      if (!handleAuthFailureIf401(err)) {
        setFeedback({
          type: 'err',
          msg: err instanceof Error ? err.message : 'Status update failed.',
        });
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleAfterPhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !loadedTicket) return;

    if (!sessionToken) {
      setVerificationError('Enter officer key to update status.');
      return;
    }
    resetInactivityTimer();

    const targetId = loadedTicket.ticket_id;
    setVerificationError(null);
    setConfirmResolved(false);
    setFeedback(null);
    replaceAfterPreview(URL.createObjectURL(file));
    setVerifyingAfter(true);

    try {
      const updated = await verifyResolution(targetId, file, sessionToken);
      replaceAfterPreview(null);
      setLoadedTicket(updated);
      onUpdated(updated);
      setFeedback({
        type: 'ok',
        msg: `${updated.ticket_id} after photo verified. Review the comparison and confirm to mark as Resolved.`,
      });
    } catch (err) {
      replaceAfterPreview(null);
      setConfirmResolved(false);
      if (!handleAuthFailureIf401(err)) {
        const msg =
          err instanceof Error
            ? err.message
            : 'After-photo check failed or timed out. Please retry with a valid photo.';
        setVerificationError(msg);
      }
    } finally {
      setVerifyingAfter(false);
    }
  };

  const handleMarkAsResolved = async () => {
    if (!loadedTicket || !confirmResolved) return;
    if (!sessionToken) {
      setVerificationError('Enter officer key to update status.');
      return;
    }
    resetInactivityTimer();
    setVerificationError(null);
    setFeedback(null);
    setResolving(true);
    try {
      const resolved = await resolveReport(loadedTicket.ticket_id, sessionToken);
      setLoadedTicket(resolved);
      onUpdated(resolved);
      setConfirmResolved(false);
      setFeedback({
        type: 'ok',
        msg: `${resolved.ticket_id} marked as RESOLVED.`,
      });
    } catch (err) {
      if (!handleAuthFailureIf401(err)) {
        setVerificationError(
          err instanceof Error ? err.message : 'Failed to mark report as Resolved.',
        );
      }
    } finally {
      setResolving(false);
    }
  };

  const handleReopenToUnderReview = async () => {
    if (!loadedTicket || !reopenReason.trim()) return;
    if (!sessionToken) {
      setVerificationError('Enter officer key to update status.');
      return;
    }
    resetInactivityTimer();
    setVerificationError(null);
    setFeedback(null);
    setReopening(true);
    try {
      const reopened = await reopenReport(loadedTicket.ticket_id, reopenReason.trim(), sessionToken);
      setLoadedTicket(reopened);
      onUpdated(reopened);
      setReopenReason('');
      setConfirmResolved(false);
      setFeedback({
        type: 'ok',
        msg: `${reopened.ticket_id} reopened to UNDER REVIEW.`,
      });
    } catch (err) {
      if (!handleAuthFailureIf401(err)) {
        setVerificationError(
          err instanceof Error ? err.message : 'Failed to reopen report.',
        );
      }
    } finally {
      setReopening(false);
    }
  };

  const totalCount = tickets.length;
  const underReviewCount = tickets.filter((t) => t.status === 'UNDER_REVIEW').length;
  const resolvedCount = tickets.filter((t) => t.status === 'RESOLVED').length;

  const loadedBeforeUrl = loadedTicket ? getPhotoUrl(loadedTicket.photo_url) : null;
  const loadedAfterUrl = loadedTicket?.after_image_url
    ? getPhotoUrl(loadedTicket.after_image_url)
    : null;
  const hasVerifiedAfterPhoto = Boolean(
    loadedTicket &&
      loadedTicket.after_image_url &&
      loadedTicket.verification_verdict === 'VERIFIED_FIXED' &&
      (loadedTicket.verification_confidence ?? 0) >= 0.55,
  );
  const canMarkResolved = Boolean(
    isAuthorized &&
      loadedTicket &&
      loadedTicket.status !== 'RESOLVED' &&
      hasVerifiedAfterPhoto &&
      confirmResolved &&
      !verifyingAfter &&
      !resolving,
  );

  return (
    <div className="space-y-6">
      {/* Officer Auth Desk */}
      <div className="np-panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#151515] pb-4">
          <div className="flex items-center gap-3.5">
            <span className="np-avatar h-11 w-11 text-sm">OT</span>
            <div>
              <div className="font-mono-label text-[#D7261E]">SIMULATED MUNICIPAL DESK</div>
              <h2 className="font-headline mt-0.5 text-2xl uppercase text-[#151515]">
                Officer Triage
              </h2>
              <p className="font-subheadline text-sm text-[#4A463F]">
                Updates reflect immediately in the Public Feed and Accountability Dashboard.
              </p>
            </div>
          </div>
          {isAuthorized ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 border border-[#151515] bg-[#151515] px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#EFEADF]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Session Unlocked
              </span>
              <button
                type="button"
                onClick={() => handleLock()}
                className="np-btn np-btn-red"
              >
                <Lock className="h-3.5 w-3.5" />
                Lock
              </button>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 border border-[#D7261E] px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#D7261E]">
              <Lock className="h-3.5 w-3.5" />
              Locked
            </span>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-b border-[#151515] pb-4 font-mono text-[11px] font-semibold uppercase tracking-[0.15em]">
          <span className="border border-[#151515] bg-[#EFEADF] px-2.5 py-1 text-[#151515]">
            Total: {totalCount}
          </span>
          <span className="border border-[#D7261E] bg-[#EFEADF] px-2.5 py-1 text-[#D7261E]">
            Under Review: {underReviewCount}
          </span>
          <span className="border border-[#151515] bg-[#151515] px-2.5 py-1 text-[#EFEADF]">
            Resolved: {resolvedCount}
          </span>
        </div>

        {!isAuthorized ? (
          <form onSubmit={handleUnlockSubmit} className="mt-4 space-y-3">
            <div className="max-w-md">
              <label className="font-mono-label block text-[#4A463F]">Officer Key</label>
              <div className="mt-1.5 flex gap-2">
                <div className="relative flex-1">
                  <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#4A463F]" />
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={officerKey}
                    onChange={(e) => setOfficerKey(e.target.value)}
                    placeholder="Enter officer key"
                    autoComplete="off"
                    className="np-input py-2 pl-9 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((prev) => !prev)}
                    aria-label={showKey ? 'Hide officer key' : 'Show officer key'}
                    className="absolute right-2.5 top-2 p-0.5 text-[#4A463F] hover:text-[#151515]"
                  >
                    {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={unlocking}
                  className="np-btn np-btn-active shrink-0"
                >
                  {unlocking ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Unlock className="h-3.5 w-3.5" />
                  )}
                  Unlock
                </button>
              </div>
            </div>
            <p className="font-mono text-xs text-[#4A463F]">
              Enter officer key to update status.
            </p>
            {authError && (
              <div
                role="alert"
                className="border-2 border-[#D7261E] bg-[#EFEADF] px-3.5 py-2.5 font-mono text-xs font-semibold text-[#D7261E]"
              >
                {authError}
              </div>
            )}
          </form>
        ) : (
          <p className="mt-4 font-mono text-xs text-[#4A463F]">
            Officer session active. Automatically locks after 30 minutes of inactivity.
          </p>
        )}

        {feedback && (
          <div
            className={`mt-4 flex items-center gap-2 border px-3.5 py-2.5 font-mono text-xs font-semibold ${
              feedback.type === 'ok'
                ? 'border-[#151515] bg-[#151515] text-[#EFEADF]'
                : 'border-[#D7261E] bg-[#EFEADF] text-[#D7261E]'
            }`}
          >
            {feedback.type === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0" />}
            <span>{feedback.msg}</span>
          </div>
        )}
      </div>

      {/* Selected Report Field Verification Workspace (Read-only load + Verified After Resolution) */}
      {loadedTicket && (
        <div
          key={loadedTicket.ticket_id}
          ref={panelRef}
          className="np-panel space-y-5 p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#151515] pb-4">
            <div className="space-y-2">
              <div className="font-mono-label text-[#D7261E]">
                FIELD VERIFICATION &middot; {loadedTicket.ticket_id}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-headline text-2xl uppercase text-[#151515]">
                  {CATEGORY_LABELS[loadedTicket.category]}
                </h3>
                <SampleBadge isSample={loadedTicket.is_sample} />
                <SeverityBadge severity={loadedTicket.severity} />
                <StatusBadge status={loadedTicket.status} />
                {loadedTicket.verification_verdict && (
                  <VerificationBadge
                    verdict={loadedTicket.verification_verdict}
                    confidence={loadedTicket.verification_confidence}
                  />
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCloseFieldVerification}
              aria-label="Close field verification"
              className="np-btn p-2"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Read-only Report Metadata */}
          <dl className="grid grid-cols-1 border border-[#151515] bg-[#EFEADF] sm:grid-cols-2 sm:divide-x sm:divide-[#151515]">
            <div className="border-b border-[#151515] p-3.5 sm:col-span-2">
              <dt className="font-mono-label text-[#4A463F]">Issue Description</dt>
              <dd className="font-body mt-1 text-sm text-[#151515]">{loadedTicket.summary_en}</dd>
              {loadedTicket.citizen_text && (
                <dd className="mt-1 font-mono text-xs text-[#4A463F]">
                  Citizen note: {loadedTicket.citizen_text}
                </dd>
              )}
            </div>
            <div className="border-b border-[#151515] p-3.5 sm:border-b-0">
              <dt className="font-mono-label text-[#4A463F]">Location</dt>
              <dd className="font-mono-card mt-1 flex items-start gap-1.5 text-xs font-semibold text-[#151515]">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D7261E]" />
                <span>
                  {loadedTicket.readable_address} ({loadedTicket.lat.toFixed(5)},{' '}
                  {loadedTicket.lng.toFixed(5)}) &bull; Ward: {loadedTicket.ward}
                </span>
              </dd>
            </div>
            <div className="p-3.5">
              <dt className="font-mono-label text-[#4A463F]">Dates</dt>
              <dd className="font-mono-card mt-1 text-xs font-semibold text-[#151515]">
                Reported: {formatDate(loadedTicket.created_at)}
                {loadedTicket.resolved_at && (
                  <span className="block text-[#D7261E]">
                    Resolved: {formatDate(loadedTicket.resolved_at)}
                  </span>
                )}
              </dd>
            </div>
          </dl>

          {/* Before vs. After Side-by-Side Comparison (stacked on mobile) */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="border border-[#151515] bg-[#EFEADF]">
              <div className="border-b border-[#151515] px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#4A463F]">
                Before (Original)
              </div>
              {loadedBeforeUrl && !beforeImgFailed ? (
                <img
                  src={loadedBeforeUrl}
                  alt={`Original photo for ${loadedTicket.ticket_id}`}
                  onError={() => setBeforeImgFailed(true)}
                  className="h-56 w-full object-cover"
                />
              ) : (
                <div className="flex h-56 items-center justify-center p-4 text-center font-mono text-xs text-[#4A463F]">
                  No photo available for this report.
                </div>
              )}
            </div>

            <div className="border border-[#151515] bg-[#EFEADF]">
              <div className="border-b border-[#151515] bg-[#151515] px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#EFEADF]">
                After (Clean / Repaired)
              </div>
              {verifyingAfter && afterPreviewUrl ? (
                <div className="relative h-56 w-full">
                  <img
                    src={afterPreviewUrl}
                    alt="Verifying after photo"
                    className="h-56 w-full object-cover opacity-50"
                  />
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#EFEADF]/80 p-3 text-center">
                    <Loader2 className="h-6 w-6 animate-spin text-[#D7261E]" />
                    <span className="mt-2 font-mono text-xs font-semibold uppercase tracking-[0.12em] text-[#151515]">
                      Comparing Before vs. After with Groq Vision...
                    </span>
                  </div>
                </div>
              ) : loadedAfterUrl ? (
                <img
                  src={loadedAfterUrl}
                  alt={`Verified clean photo for ${loadedTicket.ticket_id}`}
                  className="h-56 w-full object-cover"
                />
              ) : (
                <div className="flex h-56 items-center justify-center p-4 text-center font-mono text-xs text-[#4A463F]">
                  {isAuthorized
                    ? 'Upload an "after" photo showing the cleaned or repaired spot.'
                    : 'Enter officer key to upload an after photo and update status.'}
                </div>
              )}
            </div>
          </div>

          {loadedTicket.verification_summary && (
            <div className="border border-[#151515] bg-[#EFEADF] p-3">
              <div className="flex items-center gap-1.5 font-mono-label text-[#151515]">
                <Sparkles className="h-3.5 w-3.5 text-[#D7261E]" />
                AI Comparison Result
              </div>
              <p className="mt-1 font-body text-xs text-[#151515]">
                {loadedTicket.verification_summary}
              </p>
            </div>
          )}

          {verificationError && (
            <div
              role="alert"
              className="border-2 border-[#D7261E] bg-[#EFEADF] p-3 font-mono text-xs font-semibold text-[#D7261E]"
            >
              {verificationError}
            </div>
          )}

          {/* Status Controls: Hidden/Disabled without valid officer session */}
          {!isAuthorized ? (
            <div className="border border-[#151515] bg-[#EFEADF] px-3.5 py-3 font-mono text-xs font-semibold text-[#4A463F]">
              Enter officer key to update status.
            </div>
          ) : loadedTicket.status !== 'RESOLVED' ? (
            <div className="space-y-4 border-t border-[#151515] pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <label
                  className={`np-btn cursor-pointer ${
                    !loadedBeforeUrl || beforeImgFailed || verifyingAfter
                      ? 'pointer-events-none opacity-45'
                      : ''
                  }`}
                >
                  {verifyingAfter ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" />
                  )}
                  {verifyingAfter ? 'Verifying After Photo...' : 'Upload After Photo'}
                  <input
                    ref={afterFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={!loadedBeforeUrl || beforeImgFailed || verifyingAfter}
                    onChange={(e) => void handleAfterPhotoChange(e)}
                  />
                </label>

                {(!loadedBeforeUrl || beforeImgFailed) && (
                  <span className="font-mono text-xs text-[#4A463F]">
                    After-photo comparison requires an original before photo on this report.
                  </span>
                )}
              </div>

              <div>
                <label className="font-mono-label block text-[#4A463F]">
                  Officer Verification Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={officerNotes}
                  onChange={(e) => setOfficerNotes(e.target.value)}
                  placeholder="Optional field inspection notes for this report..."
                  className="np-input mt-1.5 px-3 py-2"
                />
              </div>

              <label
                className={`flex items-start gap-2.5 border border-[#151515] bg-[#EFEADF] p-3 font-mono text-xs ${
                  hasVerifiedAfterPhoto
                    ? 'cursor-pointer text-[#151515]'
                    : 'cursor-not-allowed text-[#4A463F] opacity-60'
                }`}
              >
                <input
                  type="checkbox"
                  checked={confirmResolved}
                  disabled={!hasVerifiedAfterPhoto}
                  onChange={(e) => setConfirmResolved(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#D7261E]"
                />
                <span>
                  I confirm the uploaded after photo shows the cleaned or repaired spot and approve
                  marking {loadedTicket.ticket_id} as Resolved.
                </span>
              </label>

              <button
                type="button"
                disabled={!canMarkResolved}
                onClick={() => void handleMarkAsResolved()}
                className="np-btn np-btn-active w-full py-3"
              >
                {resolving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Marking as Resolved...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Mark as Resolved
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-3 border-t border-[#151515] pt-4">
              <label className="font-mono-label block text-[#151515]">
                Reopen to Under Review (Reason Required)
              </label>
              <textarea
                rows={2}
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Enter reason for reopening this resolved report..."
                className="np-input px-3 py-2"
              />
              <button
                type="button"
                disabled={!reopenReason.trim() || reopening}
                onClick={() => void handleReopenToUnderReview()}
                className="np-btn np-btn-red"
              >
                {reopening ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                Reopen to Under Review
              </button>
            </div>
          )}

          {/* Status History Audit Trail */}
          {loadedTicket.status_history && loadedTicket.status_history.length > 0 && (
            <div className="border-t border-[#151515] pt-4">
              <div className="flex items-center gap-1.5 font-mono-label text-[#151515]">
                <History className="h-3.5 w-3.5 text-[#D7261E]" />
                Status History
              </div>
              <ul className="mt-2 divide-y divide-[#151515] border border-[#151515] bg-[#EFEADF] font-mono text-xs">
                {loadedTicket.status_history.map((entry, idx) => {
                  const histPhoto = getPhotoUrl(entry.after_image_url ?? null);
                  return (
                    <li key={`${entry.changed_at}-${idx}`} className="space-y-1.5 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[#151515]">
                        <span>
                          {entry.previous_status ? `${entry.previous_status} → ` : ''}
                          {entry.new_status}
                        </span>
                        <span className="text-[11px] font-normal text-[#4A463F]">
                          {formatDate(entry.changed_at)}
                        </span>
                      </div>
                      {entry.reason && (
                        <div className="text-[11px] text-[#4A463F]">Reason: {entry.reason}</div>
                      )}
                      {histPhoto && (
                        <div className="pt-1">
                          <img
                            src={histPhoto}
                            alt={`Historical verification photo ${idx + 1}`}
                            className="h-24 w-36 border border-[#151515] object-cover"
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Triage Ledger */}
      <div className="divide-y divide-[#151515] border-t-[3px] border-b-[3px] border-l border-r border-[#151515] bg-[#F5F2EA]">
        {tickets.length === 0 ? (
          <div className="p-8 text-center font-subheadline text-base text-[#4A463F]">
            No tickets available in the ledger.
          </div>
        ) : (
          tickets.map((t, index) => {
            const isSaving = savingId === t.ticket_id;
            const isLoadingVerification = loadingTicketId === t.ticket_id;
            const isSelected = loadedTicket?.ticket_id === t.ticket_id;
            const beforeUrl = getPhotoUrl(t.photo_url);
            const afterUrl = getPhotoUrl(t.after_image_url ?? null);
            return (
              <div
                key={t.ticket_id}
                className={`space-y-4 p-5 ${isSelected ? 'bg-[#EFEADF]' : ''}`}
              >
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#D7261E]">
                        §{index + 1}
                      </span>
                      <span className="font-mono text-sm font-bold tracking-wider text-[#151515]">
                        {t.ticket_id}
                      </span>
                      <SampleBadge isSample={t.is_sample} />
                      <SeverityBadge severity={t.severity} />
                      <StatusBadge status={t.status} />
                      {t.verification_verdict && (
                        <VerificationBadge
                          verdict={t.verification_verdict}
                          confidence={t.verification_confidence}
                        />
                      )}
                    </div>
                    <div className="font-mono-card text-xs text-[#4A463F]">
                      {CATEGORY_LABELS[t.category]} &bull; {t.readable_address} &bull; Ward:{' '}
                      <strong className="text-[#151515]">{t.ward}</strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isLoadingVerification}
                      onClick={() => void handleLoadFieldVerification(t)}
                      className={`np-btn ${isSelected ? 'np-btn-active' : ''}`}
                    >
                      {isLoadingVerification ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ClipboardCheck className="h-3.5 w-3.5" />
                      )}
                      Load Field Verification
                    </button>

                    {isAuthorized && t.status === 'SUBMITTED' && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleMoveToUnderReview(t)}
                        className="np-btn"
                      >
                        {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Mark Under Review
                      </button>
                    )}
                  </div>
                </div>

                {(afterUrl || t.verification_verdict) && (
                  <div className="border border-[#151515] bg-[#EFEADF] p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#151515] pb-2">
                      <span className="inline-flex items-center gap-1.5 font-mono-label text-[#151515]">
                        <Sparkles className="h-3.5 w-3.5 text-[#D7261E]" />
                        Before vs. After Verification Record
                      </span>
                      {t.verification_verdict && (
                        <VerificationBadge
                          verdict={t.verification_verdict}
                          confidence={t.verification_confidence}
                        />
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="border border-[#151515] bg-[#F5F2EA]">
                        <div className="border-b border-[#151515] px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#4A463F]">
                          Before (Original)
                        </div>
                        {beforeUrl ? (
                          <img
                            src={beforeUrl}
                            alt="Before repair"
                            className="h-36 w-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <div className="flex h-36 items-center justify-center font-mono text-xs text-[#4A463F]">
                            No photo available for this report.
                          </div>
                        )}
                      </div>
                      <div className="border border-[#151515] bg-[#F5F2EA]">
                        <div className="border-b border-[#151515] bg-[#151515] px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#EFEADF]">
                          After (Clean / Repaired)
                        </div>
                        {afterUrl ? (
                          <img
                            src={afterUrl}
                            alt="After repair"
                            className="h-36 w-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <div className="flex h-36 items-center justify-center font-mono text-xs text-[#4A463F]">
                            Pending after photo
                          </div>
                        )}
                      </div>
                    </div>
                    {t.verification_summary && (
                      <div className="mt-3">
                        <span className="np-annotation">
                          AI visual diff: {t.verification_summary}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

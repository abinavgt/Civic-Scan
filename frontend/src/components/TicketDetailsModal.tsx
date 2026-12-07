import { useEffect } from 'react';
import { Copy, X } from 'lucide-react';
import { getPhotoUrl } from '../api';
import { CATEGORY_LABELS, LANGUAGE_LABELS, type Ticket } from '../types';
import { SampleBadge, SeverityBadge, StatusBadge } from './Badges';

interface TicketDetailsModalProps {
  ticket: Ticket | null;
  error: string | null;
  onClose: () => void;
}

export function TicketDetailsModal({ ticket, error, onClose }: TicketDetailsModalProps) {
  useEffect(() => {
    if (!ticket) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ticket, onClose]);

  if (!ticket) return null;

  const duplicateOf =
    ticket.possible_duplicate_of ||
    (ticket.duplicate_flag && ticket.possible_duplicate_ids.length > 0
      ? ticket.possible_duplicate_ids[0]
      : null);

  return (
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-[#151515]/70 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ticket-detail-title"
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto border-[3px] border-[#151515] bg-[#EFEADF] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3">
          <div className="flex items-center gap-3">
            <span className="np-avatar h-10 w-10 text-xs">
              {ticket.category.slice(0, 2)}
            </span>
            <div>
              <div className="font-mono-label text-[#D7261E]">
                {CATEGORY_LABELS[ticket.category]}
              </div>
              <h3
                id="ticket-detail-title"
                className="font-headline mt-0.5 text-xl uppercase text-[#151515]"
              >
                {ticket.ticket_id}
              </h3>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close ticket details"
            onClick={onClose}
            className="np-btn p-2"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="np-double-rule" />

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <SampleBadge isSample={ticket.is_sample} />
          <SeverityBadge severity={ticket.severity} />
          <StatusBadge status={ticket.status} />
        </div>

        {error && (
          <div className="mt-3 border border-[#D7261E] bg-[#F5F2EA] px-3 py-2 font-mono text-xs text-[#D7261E]">
            ERR // {error}
          </div>
        )}

        {duplicateOf && (
          <div className="mt-3 flex items-start gap-2 border border-[#D7261E] bg-[#F5F2EA] p-3">
            <Copy className="mt-0.5 h-4 w-4 shrink-0 text-[#D7261E]" />
            <div>
              <div className="font-mono-label text-[#D7261E]">
                Possible Duplicate of {duplicateOf}
              </div>
              <p className="font-body mt-0.5 text-xs text-[#151515]">
                Recorded separately for public transparency (never auto-merged).
              </p>
            </div>
          </div>
        )}

        <p className="font-body mt-4 border-l-2 border-[#151515] pl-3 text-sm text-[#151515]">
          {ticket.summary_en}
        </p>

        <dl className="mt-5 grid grid-cols-1 border-t border-b border-l border-r border-[#151515] bg-[#F5F2EA] sm:grid-cols-2 sm:divide-x sm:divide-[#151515]">
          <div className="border-b border-[#151515] p-3.5">
            <dt className="font-mono-label text-[#4A463F]">Suggested Department</dt>
            <dd className="font-mono-card mt-1 text-xs font-semibold text-[#151515]">
              {ticket.department}
            </dd>
          </div>
          <div className="border-b border-[#151515] p-3.5">
            <dt className="font-mono-label text-[#4A463F]">Language &amp; Confidence</dt>
            <dd className="font-mono-card mt-1 text-xs font-semibold text-[#151515]">
              {LANGUAGE_LABELS[ticket.detected_language]} &bull;{' '}
              {Math.round(ticket.confidence * 100)}%
            </dd>
          </div>
          <div className="p-3.5 sm:col-span-2">
            <dt className="font-mono-label text-[#4A463F]">
              Location ({ticket.location_source})
            </dt>
            <dd className="font-mono-card mt-1 text-xs font-semibold text-[#151515]">
              {ticket.readable_address} ({ticket.lat.toFixed(5)}, {ticket.lng.toFixed(5)}) &bull;
              Ward: {ticket.ward}
            </dd>
          </div>
        </dl>

        {ticket.status_history && ticket.status_history.length > 0 && (
          <div className="mt-4 border border-[#151515] bg-[#F5F2EA] p-3.5">
            <div className="font-mono-label text-[#4A463F]">Status History</div>
            <ul className="mt-2 divide-y divide-[#151515] font-mono text-[11px]">
              {ticket.status_history.map((entry, idx) => {
                const histPhoto = getPhotoUrl(entry.after_image_url ?? null);
                return (
                  <li key={`${entry.changed_at}-${idx}`} className="py-2">
                    <div className="font-semibold text-[#151515]">
                      {entry.previous_status ? `${entry.previous_status} → ` : ''}
                      {entry.new_status}
                    </div>
                    {entry.reason && <div className="text-[#4A463F]">{entry.reason}</div>}
                    {histPhoto && (
                      <img
                        src={histPhoto}
                        alt={`Historical proof ${idx + 1}`}
                        className="mt-1.5 h-20 w-32 border border-[#151515] object-cover"
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

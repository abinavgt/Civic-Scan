import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Construction,
  Copy,
  Droplets,
  ExternalLink,
  FlaskConical,
  Layers,
  List,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Trash2,
  Waves,
  Zap,
} from 'lucide-react';
import { getComplaint, getPhotoUrl } from '../api';
import {
  CATEGORY_LABELS,
  type Category,
  type Severity,
  type Ticket,
  type TicketStatus,
} from '../types';
import { SampleBadge, SeverityBadge, StatusBadge, VerificationBadge } from './Badges';
import { LeafletMap } from './LeafletMap';
import { TicketDetailsModal } from './TicketDetailsModal';

interface PublicFeedViewProps {
  tickets: Ticket[];
  loading: boolean;
  error?: string | null;
  onRefresh: () => void;
  externalViewMode?: 'list' | 'map';
  onViewModeChange?: (mode: 'list' | 'map') => void;
}

const TIMELINE_STEPS: TicketStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'RESOLVED'];

const CATEGORY_SYMBOL_FILTERS: { id: Category | ''; label: string; icon: typeof Layers }[] = [
  { id: '', label: 'All Symbols', icon: Layers },
  { id: 'POTHOLE', label: 'Pothole', icon: Construction },
  { id: 'GARBAGE', label: 'Waste', icon: Trash2 },
  { id: 'WATER_LEAK', label: 'Water', icon: Droplets },
  { id: 'STREETLIGHT', label: 'Electric', icon: Zap },
  { id: 'DRAINAGE', label: 'Drainage', icon: Waves },
  { id: 'OTHER_CIVIC', label: 'Hazard', icon: AlertTriangle },
];

const CATEGORY_INITIALS: Record<Category, string> = {
  POTHOLE: 'RD',
  GARBAGE: 'SW',
  WATER_LEAK: 'WL',
  STREETLIGHT: 'EL',
  DRAINAGE: 'DR',
  OTHER_CIVIC: 'OC',
  NOT_CIVIC: 'NC',
};

export function PublicFeedView({
  tickets,
  loading,
  error,
  onRefresh,
  externalViewMode,
  onViewModeChange,
}: PublicFeedViewProps) {
  const [internalViewMode, setInternalViewMode] = useState<'list' | 'map'>('list');
  const viewMode = externalViewMode ?? internalViewMode;
  const setViewMode = (mode: 'list' | 'map') => {
    setInternalViewMode(mode);
    onViewModeChange?.(mode);
  };
  const [categoryFilter, setCategoryFilter] = useState<Category | ''>('');
  const [severityFilter, setSeverityFilter] = useState<Severity | ''>('');
  const [statusFilter, setStatusFilter] = useState<TicketStatus | ''>('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'live' | 'sample'>('all');
  const [uniqueOnly, setUniqueOnly] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  const openTicketDetails = async (ticket: Ticket) => {
    setSelectedTicket(ticket);
    setDetailError(null);
    try {
      const fresh = await getComplaint(ticket.ticket_id);
      setSelectedTicket(fresh);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Unable to refresh ticket details.');
    }
  };

  const liveCount = useMemo(() => tickets.filter((t) => !t.is_sample).length, [tickets]);
  const sampleCount = useMemo(() => tickets.filter((t) => t.is_sample).length, [tickets]);

  const filtered = useMemo(() => {
    return tickets.filter((t) => {
      if (categoryFilter && t.category !== categoryFilter) return false;
      if (severityFilter && t.severity !== severityFilter) return false;
      if (statusFilter && t.status !== statusFilter) return false;
      if (sourceFilter === 'live' && t.is_sample) return false;
      if (sourceFilter === 'sample' && !t.is_sample) return false;
      const isDup = Boolean(
        t.possible_duplicate_of || (t.duplicate_flag && t.possible_duplicate_ids.length > 0),
      );
      if (uniqueOnly && isDup) return false;
      return true;
    });
  }, [tickets, categoryFilter, severityFilter, statusFilter, sourceFilter, uniqueOnly]);

  return (
    <div className="space-y-5">
      {/* Newspaper Filter Desk */}
      <div className="np-panel space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSourceFilter('all')}
              className={`np-btn ${sourceFilter === 'all' ? 'np-btn-active' : ''}`}
            >
              <span>All Records ({tickets.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSourceFilter('live')}
              className={`np-btn ${sourceFilter === 'live' ? 'np-btn-active' : ''}`}
            >
              <span>Citizen Submissions ({liveCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setSourceFilter('sample')}
              className={`np-btn ${sourceFilter === 'sample' ? 'np-btn-active' : ''}`}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              <span>Sample Demo ({sampleCount})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onRefresh} className="np-btn">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <div className="inline-flex border border-[#151515]">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.15em] ${
                  viewMode === 'list'
                    ? 'bg-[#151515] text-[#EFEADF]'
                    : 'bg-transparent text-[#151515] hover:bg-[#151515] hover:text-[#EFEADF]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                List
              </button>
              <button
                type="button"
                onClick={() => setViewMode('map')}
                className={`inline-flex items-center gap-1.5 border-l border-[#151515] px-3 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.15em] ${
                  viewMode === 'map'
                    ? 'bg-[#151515] text-[#EFEADF]'
                    : 'bg-transparent text-[#151515] hover:bg-[#151515] hover:text-[#EFEADF]'
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" />
                Map
              </button>
            </div>
          </div>
        </div>

        {/* Interactive Category Symbol Bar */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[#151515] pt-3">
          {CATEGORY_SYMBOL_FILTERS.map((sym) => {
            const Icon = sym.icon;
            const active = categoryFilter === sym.id;
            return (
              <button
                key={sym.label}
                type="button"
                onClick={() => setCategoryFilter(sym.id)}
                className={`np-symbol-tile py-1 px-2.5 text-[10px] ${
                  active ? 'np-symbol-tile-active' : ''
                }`}
              >
                <Icon className="np-symbol-icon h-3 w-3" />
                <span>{sym.label}</span>
              </button>
            );
          })}
        </div>

        {/* Attribute Filters */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[#151515] pt-3">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as Category | '')}
            className="np-input w-auto px-3 py-1.5 text-xs"
          >
            <option value="">All Categories</option>
            {(Object.keys(CATEGORY_LABELS) as Category[])
              .filter((c) => c !== 'NOT_CIVIC')
              .map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
          </select>

          <select
            aria-label="Filter by severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as Severity | '')}
            className="np-input w-auto px-3 py-1.5 text-xs"
          >
            <option value="">All Severities</option>
            <option value="HIGH">HIGH</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="LOW">LOW</option>
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as TicketStatus | '')}
            className="np-input w-auto px-3 py-1.5 text-xs"
          >
            <option value="">All Statuses</option>
            <option value="SUBMITTED">SUBMITTED</option>
            <option value="UNDER_REVIEW">UNDER REVIEW</option>
            <option value="RESOLVED">RESOLVED</option>
          </select>

          <button
            type="button"
            onClick={() => setUniqueOnly((prev) => !prev)}
            className={`np-btn ${uniqueOnly ? 'np-btn-active' : ''}`}
          >
            {uniqueOnly ? 'Unique Only' : 'Show Duplicates'}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-2 border-[#D7261E] bg-[#F5F2EA] p-4 font-mono text-xs font-semibold text-[#D7261E]">
          <span>ERR // {error}</span>
          <button type="button" onClick={onRefresh} className="np-btn np-btn-red">
            Retry
          </button>
        </div>
      )}

      {loading && tickets.length === 0 && !error && (
        <div className="np-panel p-8 text-center font-mono text-xs uppercase tracking-[0.15em] text-[#4A463F]">
          Fetching India civic ledger...
        </div>
      )}

      {viewMode === 'map' ? (
        <div className="np-panel p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#151515] pb-2 font-mono text-xs text-[#4A463F]">
            <span className="font-semibold text-[#151515]">
              Showing {filtered.length} dispatches on India map
            </span>
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold uppercase tracking-[0.15em]">
              <span className="inline-flex items-center gap-1.5 text-[#D7261E]">
                <span className="h-2.5 w-2.5 bg-[#D7261E]" /> HIGH
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#4A463F]">
                <span className="h-2.5 w-2.5 bg-[#4A463F]" /> MEDIUM
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#151515]">
                <span className="h-2.5 w-2.5 bg-[#151515]" /> LOW
              </span>
            </div>
          </div>
          <div className="border border-[#151515]">
            <LeafletMap mode="tickets" tickets={filtered} heightClass="h-[480px]" />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 border-t-[3px] border-b-[3px] border-[#151515] bg-[#F5F2EA] md:grid-cols-2">
          {filtered.length === 0 ? (
            <div className="col-span-full p-10 text-center">
              {tickets.length === 0 ? (
                <span className="font-subheadline text-base text-[#4A463F]">
                  No civic reports recorded in this edition yet.
                </span>
              ) : (
                <div className="space-y-3">
                  <p className="font-subheadline text-base text-[#4A463F]">
                    No dispatches match the selected filters.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter('');
                      setSeverityFilter('');
                      setStatusFilter('');
                      setSourceFilter('all');
                      setUniqueOnly(false);
                    }}
                    className="np-btn"
                  >
                    Clear Filters
                  </button>
                </div>
              )}
            </div>
          ) : (
            filtered.map((t, index) => {
              const photoSrc = getPhotoUrl(t.photo_url);
              const afterPhotoSrc = getPhotoUrl(t.after_image_url ?? null);
              const activeStep = TIMELINE_STEPS.indexOf(t.status);
              const duplicateOf =
                t.possible_duplicate_of ||
                (t.duplicate_flag && t.possible_duplicate_ids.length > 0
                  ? t.possible_duplicate_ids[0]
                  : null);
              const rightColClass = index % 2 === 1 ? 'md:border-l md:border-[#151515]' : '';
              return (
                <article
                  key={t.ticket_id}
                  className={`np-card-lift flex flex-col justify-between border-b border-[#151515] p-5 ${rightColClass}`}
                >
                  <div>
                    {/* Header Row with Serif Avatar + Ticket ID + Sample Badge */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#151515] pb-3">
                      <div className="flex items-center gap-3">
                        <span className="np-avatar h-9 w-9 text-xs">
                          {CATEGORY_INITIALS[t.category] || 'CS'}
                        </span>
                        <div>
                          <div className="font-mono text-xs font-bold tracking-wider text-[#151515]">
                            §{index + 1} &middot; {t.ticket_id}
                          </div>
                          <div className="font-mono text-[10px] uppercase tracking-[0.15em] text-[#4A463F]">
                            {CATEGORY_LABELS[t.category]}
                          </div>
                        </div>
                      </div>
                      <SampleBadge isSample={t.is_sample} />
                    </div>

                    {/* Attribute Chips */}
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <SeverityBadge severity={t.severity} />
                      <StatusBadge status={t.status} />
                      {t.verification_verdict && (
                        <VerificationBadge
                          verdict={t.verification_verdict}
                          confidence={t.verification_confidence}
                        />
                      )}
                      {duplicateOf && (
                        <span className="inline-flex items-center gap-1 border border-[#D7261E] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#D7261E]">
                          <Copy className="h-3 w-3" />
                          DUP OF {duplicateOf}
                        </span>
                      )}
                    </div>

                    {/* Photos */}
                    {photoSrc && afterPhotoSrc ? (
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <div className="border border-[#151515] bg-[#EFEADF]">
                          <div className="border-b border-[#151515] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#4A463F]">
                            Before
                          </div>
                          <img
                            src={photoSrc}
                            alt={t.summary_en}
                            className="h-36 w-full object-cover"
                            loading="lazy"
                          />
                        </div>
                        <div className="border border-[#151515] bg-[#EFEADF]">
                          <div className="border-b border-[#151515] bg-[#151515] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#EFEADF]">
                            After
                          </div>
                          <img
                            src={afterPhotoSrc}
                            alt="Verified repair"
                            className="h-36 w-full object-cover"
                            loading="lazy"
                          />
                        </div>
                      </div>
                    ) : (
                      photoSrc && (
                        <div className="mt-3 border border-[#151515] bg-[#EFEADF]">
                          <img
                            src={photoSrc}
                            alt={t.summary_en}
                            className="h-44 w-full object-cover"
                            loading="lazy"
                          />
                        </div>
                      )
                    )}

                    {t.verification_summary && (
                      <div className="mt-3 border border-[#151515] bg-[#EFEADF] p-2.5">
                        <span className="np-annotation">
                          AI repair check: {t.verification_summary}
                        </span>
                      </div>
                    )}

                    <p className="font-body mt-3 text-sm text-[#151515]">{t.summary_en}</p>

                    <div className="font-mono-card mt-3 space-y-1 text-xs text-[#4A463F]">
                      <div className="flex items-start gap-1.5">
                        <MapPin className="mt-1 h-3.5 w-3.5 shrink-0 text-[#D7261E]" />
                        <span>
                          {t.readable_address} &bull; Ward:{' '}
                          <strong className="text-[#151515]">{t.ward}</strong>
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>Dept: {t.department}</span>
                        <button
                          type="button"
                          onClick={() => void openTicketDetails(t)}
                          className="inline-flex items-center gap-1 border-b border-[#151515] font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-[#151515] hover:border-[#D7261E] hover:text-[#D7261E]"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Details
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Status Timeline */}
                  <div className="mt-4 border-t border-[#151515] pt-3">
                    <div className="grid grid-cols-3 gap-2">
                      {TIMELINE_STEPS.map((step, idx) => {
                        const done = idx <= activeStep;
                        return (
                          <div key={step} className="space-y-1">
                            <div
                              className={`h-1.5 border border-[#151515] ${
                                done
                                  ? step === 'RESOLVED'
                                    ? 'bg-[#D7261E] border-[#D7261E]'
                                    : 'bg-[#151515]'
                                  : 'bg-[#EFEADF]'
                              }`}
                            />
                            <div
                              className={`font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
                                done ? 'text-[#151515]' : 'text-[#4A463F]'
                              }`}
                            >
                              {step.replace('_', ' ')}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}

      <TicketDetailsModal
        ticket={selectedTicket}
        error={detailError}
        onClose={() => {
          setSelectedTicket(null);
          setDetailError(null);
        }}
      />
    </div>
  );
}

import { useMemo } from 'react';
import { BarChart3, CheckCircle2, Clock, FlaskConical, ShieldCheck } from 'lucide-react';
import {
  CATEGORY_LABELS,
  type Category,
  type DashboardMetrics,
  type DashboardSummary,
  type Ticket,
} from '../types';

interface DashboardViewProps {
  summary: DashboardSummary | null;
  tickets: Ticket[];
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
}

function medianResolutionHours(tickets: Ticket[]): number | null {
  const durations = tickets
    .filter((t) => t.status === 'RESOLVED' && t.resolved_at)
    .map((t) => {
      const start = new Date(t.created_at).getTime();
      const end = new Date(t.resolved_at as string).getTime();
      return Math.max(0, (end - start) / 3_600_000);
    })
    .sort((a, b) => a - b);

  if (durations.length === 0) return null;
  const mid = Math.floor(durations.length / 2);
  const val =
    durations.length % 2 === 0 ? (durations[mid - 1] + durations[mid]) / 2 : durations[mid];
  return Number(val.toFixed(1));
}

function MetricsSection({
  sectionIndex,
  title,
  subtitle,
  badge,
  metrics,
  sectionTickets,
  showWards,
  barColorClass,
}: {
  sectionIndex: string;
  title: string;
  subtitle: string;
  badge: React.ReactNode;
  metrics: DashboardMetrics;
  sectionTickets: Ticket[];
  showWards: boolean;
  barColorClass: string;
}) {
  const openCount = metrics.total - metrics.resolved_count;
  const medianHours = useMemo(() => medianResolutionHours(sectionTickets), [sectionTickets]);

  const wardCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of sectionTickets) {
      counts[t.ward] = (counts[t.ward] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [sectionTickets]);

  const categories = Object.entries(metrics.by_category).sort((a, b) => b[1] - a[1]);
  const maxCat = Math.max(1, ...categories.map(([, v]) => v));

  return (
    <section className="np-panel">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#151515] p-5">
        <div>
          <div className="font-mono-label text-[#D7261E]">{sectionIndex} LEDGER</div>
          <h2 className="font-headline mt-1 text-2xl uppercase text-[#151515]">{title}</h2>
          <p className="font-subheadline mt-1 text-sm text-[#4A463F]">{subtitle}</p>
        </div>
        {badge}
      </div>

      {/* KPI Cells */}
      <div className="grid grid-cols-2 border-b border-[#151515] sm:grid-cols-4 sm:divide-x sm:divide-[#151515]">
        <div className="border-b border-r border-[#151515] p-4 sm:border-b-0 sm:border-r-0">
          <div className="font-mono-label text-[#4A463F]">Total Reports</div>
          <div className="font-headline mt-1.5 text-3xl text-[#151515]">{metrics.total}</div>
        </div>
        <div className="border-b border-[#151515] p-4 sm:border-b-0">
          <div className="flex items-center gap-1 font-mono-label text-[#D7261E]">
            <Clock className="h-3.5 w-3.5" /> Open
          </div>
          <div className="font-headline mt-1.5 text-3xl text-[#D7261E]">{openCount}</div>
        </div>
        <div className="border-r border-[#151515] p-4 sm:border-r-0">
          <div className="flex items-center gap-1 font-mono-label text-[#151515]">
            <CheckCircle2 className="h-3.5 w-3.5" /> Resolved
          </div>
          <div className="font-headline mt-1.5 text-3xl text-[#151515]">
            {metrics.resolved_count}
          </div>
        </div>
        <div className="bg-[#EFEADF] p-4">
          <div className="font-mono-label text-[#4A463F]">Median Resolution</div>
          <div className="font-headline mt-1.5 text-3xl text-[#151515]">
            {medianHours !== null ? `${medianHours}h` : '—'}
          </div>
        </div>
      </div>

      {/* Category & Severity Columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 md:divide-x md:divide-[#151515]">
        {/* Category Breakdown */}
        <div className="p-5">
          <h3 className="flex items-center gap-1.5 border-b border-[#151515] pb-2 font-mono-label text-[#151515]">
            <BarChart3 className="h-3.5 w-3.5 text-[#D7261E]" /> Category Breakdown
          </h3>
          {categories.length === 0 ? (
            <p className="font-subheadline mt-3 text-sm text-[#4A463F]">
              No live citizen records submitted yet.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {categories.map(([cat, count]) => (
                <div key={cat}>
                  <div className="flex justify-between font-mono text-xs">
                    <span className="text-[#151515]">
                      {CATEGORY_LABELS[cat as Category] || cat}
                    </span>
                    <span className="font-bold text-[#151515]">{count}</span>
                  </div>
                  <div className="mt-1 h-2 w-full border border-[#151515] bg-[#EFEADF]">
                    <div
                      className={`h-full ${barColorClass}`}
                      style={{ width: `${Math.round((count / maxCat) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Severity & Ward Breakdown */}
        <div className="space-y-5 border-t border-[#151515] p-5 md:border-t-0">
          <div>
            <h3 className="border-b border-[#151515] pb-2 font-mono-label text-[#151515]">
              Severity Distribution
            </h3>
            <div className="mt-3 grid grid-cols-3 divide-x divide-[#151515] border border-[#151515] bg-[#EFEADF]">
              {(['HIGH', 'MEDIUM', 'LOW'] as const).map((sev) => (
                <div key={sev} className="p-3 text-center">
                  <div
                    className={`font-mono text-[10px] font-bold uppercase tracking-[0.15em] ${
                      sev === 'HIGH' ? 'text-[#D7261E]' : 'text-[#4A463F]'
                    }`}
                  >
                    {sev}
                  </div>
                  <div className="font-headline mt-1 text-2xl text-[#151515]">
                    {metrics.by_severity[sev] || 0}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {showWards && (
            <div>
              <h3 className="border-b border-[#151515] pb-2 font-mono-label text-[#151515]">
                Ward Breakdown (Sample Dataset)
              </h3>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {wardCounts.map(([ward, count]) => (
                  <span
                    key={ward}
                    className="border border-[#151515] bg-[#EFEADF] px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.12em] text-[#151515]"
                  >
                    {ward}: <strong>{count}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function DashboardView({ summary, tickets, loading, error, onRetry }: DashboardViewProps) {
  if (loading && !summary) {
    return (
      <div className="np-panel p-8 text-center font-mono text-xs uppercase tracking-[0.15em] text-[#4A463F]">
        Loading accountability metrics...
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-2 border-[#D7261E] bg-[#F5F2EA] p-6 font-mono text-xs font-semibold text-[#D7261E]">
        <span>ERR // {error || 'Unable to load dashboard summary. Backend may be unavailable.'}</span>
        {onRetry && (
          <button type="button" onClick={onRetry} className="np-btn np-btn-red">
            Retry
          </button>
        )}
      </div>
    );
  }

  const realTickets = tickets.filter((t) => !t.is_sample);
  const sampleTickets = tickets.filter((t) => t.is_sample);

  return (
    <div className="space-y-6">
      <MetricsSection
        sectionIndex="§1"
        title="Citizen Submissions"
        subtitle="Reports submitted via CivicScan (strictly separated from sample data)"
        badge={
          <span className="inline-flex items-center gap-1.5 border border-[#151515] bg-[#151515] px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#EFEADF]">
            <ShieldCheck className="h-3.5 w-3.5" />
            CITIZEN SUBMISSION
          </span>
        }
        metrics={summary.real}
        sectionTickets={realTickets}
        showWards={false}
        barColorClass="bg-[#151515]"
      />

      <MetricsSection
        sectionIndex="§2"
        title="India Sample Dataset (15 Records)"
        subtitle="Pre-seeded demonstration records across 15 Indian cities & wards (never merged with live metrics)"
        badge={
          <span className="inline-flex items-center gap-1.5 border border-[#4A463F] bg-[#EFEADF] px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.15em] text-[#4A463F]">
            <FlaskConical className="h-3.5 w-3.5" />
            SAMPLE DATA &mdash; DEMONSTRATION ONLY
          </span>
        }
        metrics={summary.sample}
        sectionTickets={sampleTickets}
        showWards={true}
        barColorClass="bg-[#D7261E]"
      />
    </div>
  );
}

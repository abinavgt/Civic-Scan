import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Camera,
  Cpu,
  Crosshair,
  FilePlus2,
  Globe2,
  Info,
  MapPin,
  Mic,
  Scale,
  Shield,
} from 'lucide-react';
import { getDashboardSummary, getHealth, listComplaints } from './api';
import { ArchitectureModal } from './components/ArchitectureModal';
import { CivicBotWidget } from './components/CivicBotWidget';
import { DashboardView } from './components/DashboardView';
import { OfficerTriageView } from './components/OfficerTriageView';
import { PublicFeedView } from './components/PublicFeedView';
import { ReportIssueView } from './components/ReportIssueView';
import type {
  AppTab,
  CivicStepKey,
  DashboardSummary,
  HealthInfo,
  ReportCaseProgress,
  Ticket,
} from './types';

type Tab = AppTab;

const TRUST_BANNER =
  'Spot the hazard. Verify the proof. Fix the city — not affiliated with Government.';

const EDITION_DATE = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
})
  .format(new Date())
  .toUpperCase();

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('report');
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [showArchitecture, setShowArchitecture] = useState(false);
  const [feedViewMode, setFeedViewMode] = useState<'list' | 'map'>('list');
  const [caseProgress, setCaseProgress] = useState<ReportCaseProgress>({
    hasPhoto: false,
    hasLocation: false,
    hasVoiceOrNote: false,
    hasBrief: false,
    submitted: false,
  });
  const [highlightedStep, setHighlightedStep] = useState<CivicStepKey | null>(null);
  const [externalStepPrompt, setExternalStepPrompt] = useState<{
    step: CivicStepKey;
    nonce: number;
  } | null>(null);

  const handleFocusStep = useCallback((step: CivicStepKey) => {
    setHighlightedStep(step);
  }, []);

  const handleClearFocusedStep = useCallback(() => {
    setHighlightedStep(null);
  }, []);

  const handleAskCivicStep = useCallback((step: CivicStepKey) => {
    setExternalStepPrompt({ step, nonce: Date.now() });
    handleFocusStep(step);
  }, [handleFocusStep]);

  const loadAll = useCallback(async () => {
    setLoadingData(true);
    setDataError(null);
    try {
      const [listRes, summaryRes, healthRes] = await Promise.all([
        listComplaints({ limit: 100 }),
        getDashboardSummary(),
        getHealth().catch(() => null),
      ]);
      setTickets(listRes.items);
      setSummary(summaryRes);
      if (healthRes) setHealth(healthRes);
    } catch (err) {
      setDataError(
        err instanceof Error
          ? `Unable to reach CivicScan backend (${err.message}).`
          : 'Unable to reach CivicScan backend.',
      );
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleTicketSubmitted = (ticket: Ticket) => {
    setTickets((prev) => [ticket, ...prev]);
    void loadAll();
  };

  const handleTicketUpdated = (updated: Ticket) => {
    setTickets((prev) => prev.map((t) => (t.ticket_id === updated.ticket_id ? updated : t)));
    void loadAll();
  };

  const tabs: { id: Tab; num: string; label: string; icon: typeof FilePlus2 }[] = [
    { id: 'report', num: '§1', label: 'Report Issue', icon: FilePlus2 },
    { id: 'feed', num: '§2', label: 'Public Feed & Map', icon: Globe2 },
    { id: 'dashboard', num: '§3', label: 'Accountability', icon: BarChart3 },
    { id: 'triage', num: '§4', label: 'Officer Triage', icon: Shield },
  ];

  const heroHeadlines: Record<Tab, { kicker: string; line1: string; line2Red: string; sub: string }> = {
    report: {
      kicker: 'CITIZEN INTAKE DESK · MULTIMODAL EVIDENCE TRIAGE',
      line1: 'DOCUMENT THE STREET.',
      line2Red: 'CONFIRM BEFORE RECORD.',
      sub: 'Capture and upload the issue, pin the location and approve the structured civic brief before publishing.',
    },
    feed: {
      kicker: 'PUBLIC LEDGER · OPEN TRANSPARENCY ARCHIVE',
      line1: 'LIVE CITIZEN REPORTS',
      line2Red: '& INDIA FIELD MAP.',
      sub: 'Every confirmed civic submission recorded separately from the 15 demonstration records — never auto-merged.',
    },
    dashboard: {
      kicker: 'CIVIC AUDIT · STRICT SAMPLE ISOLATION',
      line1: 'ACCOUNTABILITY METRICS',
      line2Red: 'BY CITY & DEPARTMENT.',
      sub: 'Live citizen intake and pre-seeded India demonstration figures reported in strictly separated ledgers.',
    },
    triage: {
      kicker: 'PROTOTYPE SIMULATION · CLOSED-LOOP VERIFICATION',
      line1: 'OFFICER TRIAGE &',
      line2Red: 'BEFORE-VS-AFTER AUDIT.',
      sub: 'Token-gated status transitions and multimodal AI repair verification against original citizen evidence.',
    },
  };

  const currentHero = heroHeadlines[activeTab];
  const totalReportsCount = summary ? summary.real.total + summary.sample.total : tickets.length;
  const resolvedReportsCount = summary
    ? summary.real.resolved_count + summary.sample.resolved_count
    : tickets.filter((t) => t.status === 'RESOLVED').length;
  const openReviewCount = Math.max(0, totalReportsCount - resolvedReportsCount);

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[#EFEADF] text-[#151515]">
      {/* Masthead */}
      <header className="mx-auto w-full max-w-7xl px-4 pt-5 sm:px-6">
        {/* Top Row */}
        <div className="flex flex-wrap items-center justify-center pb-2 text-center font-mono text-[11px] uppercase tracking-[0.15em] text-[#4A463F]">
          <span>SMARTER STREETS START WITH VERIFIED EYES ON EVERY BLOCK</span>
        </div>

        <div className="np-double-rule" />

        {/* Centered Huge Title */}
        <div className="py-4 text-center sm:py-6">
          <h1
            className="font-headline uppercase text-[#151515]"
            style={{ fontSize: 'clamp(2.5rem, 8vw, 5.25rem)' }}
          >
            CivicScan
          </h1>
        </div>

        <div className="np-double-rule" />

        {/* Edition, Date, and Architecture Link Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-2.5 font-mono text-[11px] uppercase tracking-[0.15em] text-[#151515]">
          <span>INDIAN EDITION &middot; INDEPENDENT PROTOTYPE</span>
          <span className="text-[#4A463F]">{EDITION_DATE}</span>
          <button
            type="button"
            onClick={() => setShowArchitecture(true)}
            className="inline-flex items-center gap-1.5 border-b border-[#151515] pb-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-[#151515] hover:border-[#D7261E] hover:text-[#D7261E]"
          >
            <Info className="h-3.5 w-3.5" />
            Architecture &amp; Pipeline
          </button>
        </div>

        <div className="np-rule-thin" />

        {/* Section Navigation Strip */}
        <nav
          aria-label="Primary sections"
          className="flex flex-wrap items-center justify-between gap-2 py-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`np-btn ${active ? 'np-btn-active' : ''}`}
                >
                  <span className={active ? 'text-[#EFEADF]' : 'text-[#D7261E]'}>{tab.num}</span>
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('feed')}
              className="np-chip border-[#D7261E] text-[#D7261E]"
              title="Open §2 Public Feed & Map"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#D7261E] animate-pulse" />
              Open Review: {openReviewCount}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="np-chip"
              title="Open §3 Accountability"
            >
              Verified Resolved: {resolvedReportsCount}
            </button>
          </div>
        </nav>

        <div className="np-rule-thin" />

        {/* Hero Block */}
        <section className="py-5 sm:py-6">
          <div className="font-mono-label text-[#4A463F]">{currentHero.kicker}</div>
          <h2
            className="font-headline mt-2 uppercase text-[#151515]"
            style={{ fontSize: 'clamp(1.75rem, 4.4vw, 3.25rem)' }}
          >
            <span className="block">{currentHero.line1}</span>
            <span className="block text-[#D7261E]">{currentHero.line2Red}</span>
          </h2>
          <p className="font-subheadline mt-2.5 max-w-3xl text-base text-[#151515] sm:text-lg">
            {currentHero.sub}
          </p>

          {/* Interactive Symbol Action Strip */}
          <div
            id="civic-interactive-symbols"
            aria-label="Interactive workflow symbols"
            className="mt-4 flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              onClick={() => {
                setActiveTab('report');
                window.setTimeout(() => handleAskCivicStep('photo'), 60);
              }}
              className="np-symbol-tile"
            >
              <Camera className="np-symbol-icon h-3.5 w-3.5" />
              <span>Visual Gate</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('report');
                window.setTimeout(() => handleAskCivicStep('location'), 60);
              }}
              className="np-symbol-tile"
            >
              <Crosshair className="np-symbol-icon h-3.5 w-3.5" />
              <span>Pinpoint GPS</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('report');
                window.setTimeout(() => handleAskCivicStep('voice'), 60);
              }}
              className="np-symbol-tile"
            >
              <Mic className="np-symbol-icon h-3.5 w-3.5" />
              <span>Voice Note</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFeedViewMode('map');
                setActiveTab('feed');
              }}
              className={`np-symbol-tile ${
                activeTab === 'feed' && feedViewMode === 'map' ? 'np-symbol-tile-active' : ''
              }`}
            >
              <MapPin className="np-symbol-icon h-3.5 w-3.5" />
              <span>India Live Map</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`np-symbol-tile ${activeTab === 'dashboard' ? 'np-symbol-tile-active' : ''}`}
            >
              <Scale className="np-symbol-icon h-3.5 w-3.5" />
              <span>Audit Ledger</span>
            </button>
            <button
              type="button"
              onClick={() => setShowArchitecture(true)}
              className="np-symbol-tile"
            >
              <Cpu className="np-symbol-icon h-3.5 w-3.5" />
              <span>AI Pipeline</span>
            </button>
          </div>
        </section>

        <div className="np-rule-thick" />
      </header>

      {/* Main Workspace */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {activeTab === 'report' && (
          <ReportIssueView
            onSubmitted={handleTicketSubmitted}
            onNavigateFeed={() => setActiveTab('feed')}
            onProgressChange={setCaseProgress}
            highlightedStep={highlightedStep}
            onAskCivicStep={handleAskCivicStep}
          />
        )}
        {activeTab === 'feed' && (
          <PublicFeedView
            tickets={tickets}
            loading={loadingData}
            error={dataError}
            onRefresh={loadAll}
            externalViewMode={feedViewMode}
            onViewModeChange={setFeedViewMode}
          />
        )}
        {activeTab === 'dashboard' && (
          <DashboardView
            summary={summary}
            tickets={tickets}
            loading={loadingData}
            error={dataError}
            onRetry={loadAll}
          />
        )}
        {activeTab === 'triage' && (
          <OfficerTriageView tickets={tickets} onUpdated={handleTicketUpdated} />
        )}
      </main>

      {/* Newspaper Colophon Footer */}
      <footer className="mx-auto w-full max-w-7xl px-4 pb-8 pt-4 sm:px-6">
        <div className="np-double-rule" />
        <div className="flex flex-wrap items-center justify-between gap-2 py-3 font-mono text-[11px] uppercase tracking-[0.15em] text-[#4A463F]">
          <span>CIVICSCAN &middot; CIVIC TRANSPARENCY PRESS</span>
          <span>{TRUST_BANNER}</span>
        </div>
      </footer>

      <ArchitectureModal
        open={showArchitecture}
        onClose={() => setShowArchitecture(false)}
        health={health}
      />

      <CivicBotWidget
        activeTab={activeTab}
        onNavigateTab={setActiveTab}
        caseProgress={caseProgress}
        focusedStep={highlightedStep}
        onFocusStep={handleFocusStep}
        onClearFocusedStep={handleClearFocusedStep}
        externalStepPrompt={externalStepPrompt}
      />
    </div>
  );
}

export default App;

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FlaskConical,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { Severity, TicketStatus, VerificationVerdict } from '../types';

export function SampleBadge({ isSample }: { isSample: boolean }) {
  if (isSample) {
    return (
      <span className="inline-flex items-center gap-1.5 border border-[#4A463F] bg-[#EFEADF] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.15em] text-[#4A463F]">
        <FlaskConical className="h-3 w-3" />
        SAMPLE DATA &mdash; DEMO ONLY
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 border border-[#151515] bg-[#151515] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.15em] text-[#EFEADF]">
      <ShieldCheck className="h-3 w-3" />
      CITIZEN SUBMISSION
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const styles: Record<Severity, string> = {
    HIGH: 'border-[#D7261E] bg-[#D7261E] text-[#EFEADF]',
    MEDIUM: 'border-[#151515] bg-[#EFEADF] text-[#151515]',
    LOW: 'border-[#4A463F] bg-transparent text-[#4A463F]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.15em] ${styles[severity]}`}
    >
      <AlertTriangle className="h-3 w-3" />
      {severity}
    </span>
  );
}

export function StatusBadge({ status }: { status: TicketStatus }) {
  const styles: Record<TicketStatus, string> = {
    SUBMITTED: 'border-[#4A463F] bg-transparent text-[#4A463F]',
    UNDER_REVIEW: 'border-[#D7261E] bg-transparent text-[#D7261E]',
    RESOLVED: 'border-[#151515] bg-[#151515] text-[#EFEADF]',
  };
  const Icon = status === 'RESOLVED' ? CheckCircle2 : Clock;
  return (
    <span
      className={`inline-flex items-center gap-1 border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.15em] ${styles[status]}`}
    >
      <Icon className="h-3 w-3" />
      {status.replace('_', ' ')}
    </span>
  );
}

export function VerificationBadge({
  verdict,
  confidence,
}: {
  verdict: VerificationVerdict;
  confidence?: number | null;
}) {
  const config: Record<
    VerificationVerdict,
    { label: string; style: string; icon: typeof ShieldCheck }
  > = {
    VERIFIED_FIXED: {
      label: 'VERIFIED FIXED',
      style: 'border-[#151515] bg-[#151515] text-[#EFEADF]',
      icon: ShieldCheck,
    },
    PARTIAL_FIX: {
      label: 'PARTIAL FIX',
      style: 'border-[#151515] bg-[#EFEADF] text-[#151515]',
      icon: Sparkles,
    },
    UNRELATED_PHOTO: {
      label: 'UNRELATED PHOTO',
      style: 'border-[#D7261E] bg-[#D7261E] text-[#EFEADF]',
      icon: ShieldAlert,
    },
  };
  const { label, style, icon: Icon } = config[verdict];
  const pct =
    confidence !== undefined && confidence !== null ? ` · ${Math.round(confidence * 100)}%` : '';
  return (
    <span
      className={`inline-flex items-center gap-1 border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.15em] ${style}`}
    >
      <Icon className="h-3 w-3" />
      {label}
      {pct}
    </span>
  );
}

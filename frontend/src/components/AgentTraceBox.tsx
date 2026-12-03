import { useState } from "react";
import { Bot, CheckCircle2, AlertTriangle, XCircle, ChevronDown, ChevronUp } from "lucide-react";
import type { AgentTraceStep } from "../types";

interface Props {
  title?: string;
  summary?: string | null;
  verdict?: string | null;
  confidence?: number | null;
  trace?: AgentTraceStep[];
  defaultOpen?: boolean;
}

export function AgentTraceBox({
  title = "Анализ ИИ-агента",
  summary,
  verdict,
  confidence,
  trace = [],
  defaultOpen = false,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);

  if (!summary && trace.length === 0) return null;

  return (
    <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <Bot className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-teal-dark)]" />
          <div>
            <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-800">
              <span>{title}</span>
              {verdict && (
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-teal-800 border border-teal-200">
                  {verdict}
                </span>
              )}
              {typeof confidence === "number" && (
                <span className="text-xs font-normal text-slate-600">
                  уверенность {Math.round(confidence * 100)}%
                </span>
              )}
            </div>
            {summary && <p className="mt-1 text-slate-700">{summary}</p>}
          </div>
        </div>
        {trace.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100"
          >
            <span>Шаги ({trace.length})</span>
            {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      {open && trace.length > 0 && (
        <ol className="mt-2.5 space-y-1.5 border-t border-teal-200/70 pt-2.5">
          {trace.map((step) => (
            <li key={`${step.step}-${step.tool}`} className="flex items-start gap-2 text-xs text-slate-700">
              {step.status === "ok" && <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--kzn-green)]" />}
              {step.status === "warn" && <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--kzn-warn)]" />}
              {step.status === "fail" && <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--kzn-danger)]" />}
              <div>
                <span className="font-mono font-semibold text-slate-800">
                  #{step.step} {step.tool}
                </span>
                {typeof step.duration_ms === "number" && (
                  <span className="ml-1.5 text-slate-400">({step.duration_ms} мс)</span>
                )}
                <div className="text-slate-600">{step.detail}</div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

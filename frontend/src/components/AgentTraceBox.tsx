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
  reportRecommendation?: boolean;
}

const VERDICT_LABELS: Record<string, string> = {
  approve: "Рекомендовано одобрить",
  needs_human: "Нужна проверка человека",
  needs_revision: "На доработку",
  needs_fix: "Нужны правки заявки",
  duplicate_detected: "Обнаружен дубль",
  auto_approved_poll: "Автоподтверждено (опрос)",
  auto_approved_code: "Автоподтверждено (код)",
  incomplete_report: "Неполный отчёт",
  incomplete_poll: "Неполный опрос",
  invalid_code: "Неверный код",
  code_already_used: "Код уже использован",
};

const RISK_LABELS: Record<string, string> = {
  low: "низкий риск",
  medium: "средний риск",
  high: "высокий риск",
};

const TOOL_LABELS: Record<string, string> = {
  check_required_fields: "Проверка полей",
  check_duplicate_tasks: "Поиск дублей заданий",
  policy_and_clarity_audit: "Аудит по 3 осям",
  check_idempotency: "Защита от повтора",
  verify_embedded_poll: "Проверка мини-опроса",
  verify_offline_code: "Проверка кода",
  check_report_completeness: "Полнота отчёта",
  check_antifraud_duplicates: "Поиск повторов текста и фото",
  decompose_task_criteria: "Декомпозиция критериев",
  verify_criteria_eval: "Оценка по критериям",
  semantic_relevance_eval: "Семантическая оценка",
  routing_decision: "Маршрутизация",
};

function formatVerdictBadge(raw: string): string {
  const parts = raw.split(" · ");
  const formatted = parts.map((part) => {
    const trimmed = part.trim();
    if (VERDICT_LABELS[trimmed]) return VERDICT_LABELS[trimmed];
    if (trimmed.startsWith("риск ")) {
      const level = trimmed.slice(5).trim();
      return RISK_LABELS[level] ?? trimmed;
    }
    return trimmed;
  });
  return formatted.join(" · ");
}

export function AgentTraceBox({
  title = "Анализ ИИ-агента",
  summary,
  verdict,
  confidence,
  trace = [],
  defaultOpen = false,
  reportRecommendation = false,
}: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const visibleTrace = reportRecommendation
    ? trace.filter((step) => step.tool !== "decompose_task_criteria" && step.tool !== "routing_decision")
    : trace;
  const usedFallback = reportRecommendation && visibleTrace.some((step) => step.detail.startsWith("[local_fallback]"));
  const displayedSummary = usedFallback
    ? "ИИ не оценил отчёт. Сверьте его с критериями задания."
    : reportRecommendation ? summary?.replace(/\s*\(SHA-256\)/g, "") : summary;

  if (!summary && trace.length === 0) return null;

  const isHighRisk = Boolean(verdict && (verdict.includes("high") || verdict.includes("duplicate_detected")));
  const isWarn = Boolean(
    !isHighRisk &&
      (usedFallback || (verdict &&
        (verdict.includes("needs_fix") || verdict.includes("needs_revision") || verdict.includes("needs_human") || verdict.includes("medium"))))
  );

  return (
    <div
      className={`rounded-xl border p-3 text-sm ${
        isHighRisk
          ? "border-red-200 bg-red-50/70"
          : isWarn
          ? "border-amber-200 bg-amber-50/70"
          : "border-teal-200 bg-teal-50/60"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <Bot
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              isHighRisk ? "text-red-600" : isWarn ? "text-amber-600" : "text-[var(--kzn-teal-dark)]"
            }`}
          />
          <div>
            <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-800">
              <span>{title}</span>
              {verdict && (
                <span
                  className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
                    isHighRisk
                      ? "border-red-200 bg-white text-red-700"
                      : isWarn
                      ? "border-amber-200 bg-white text-amber-800"
                      : "border-teal-200 bg-white text-teal-800"
                  }`}
                >
                  {usedFallback ? "Оценка ИИ недоступна" : reportRecommendation && verdict === "needs_revision"
                    ? "Рекомендовано вернуть на доработку"
                    : formatVerdictBadge(verdict)}
                </span>
              )}
              {!reportRecommendation && typeof confidence === "number" && (
                <span className="text-xs font-normal text-slate-600">
                  уверенность {Math.floor(confidence * 100)}%
                </span>
              )}
            </div>
            {displayedSummary && <p className="mt-1 text-slate-700">{displayedSummary}</p>}
            {reportRecommendation && <p className="mt-1 text-xs text-slate-600">Решение по отчёту принимает организатор.</p>}
          </div>
        </div>
        {visibleTrace.length > 0 && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-teal-800 hover:bg-teal-100"
          >
            <span>{reportRecommendation ? "Подробности" : `Шаги (${visibleTrace.length})`}</span>
            {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      {open && visibleTrace.length > 0 && (
        <ol className="mt-2.5 space-y-2 border-t border-teal-200/70 pt-2.5">
          {visibleTrace.map((step) => (
            <li key={`${step.step}-${step.tool}`} className="flex items-start gap-2 text-xs text-slate-700">
              {step.status === "ok" && <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--kzn-green)]" />}
              {step.status === "warn" && <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--kzn-warn)]" />}
              {step.status === "fail" && <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--kzn-danger)]" />}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-800">
                    {!reportRecommendation && `#${step.step} `}{TOOL_LABELS[step.tool] ?? step.tool}
                  </span>
                  {!reportRecommendation && (
                    <>
                      <span className="rounded bg-white/80 px-1.5 py-0.2 font-mono text-[10px] text-slate-500">
                        {step.tool}
                      </span>
                      {typeof step.duration_ms === "number" && (
                        <span className="text-slate-400">({step.duration_ms} мс)</span>
                      )}
                    </>
                  )}
                </div>
                <div className="mt-0.5 text-slate-600">
                  {reportRecommendation
                    ? step.tool === "verify_criteria_eval"
                      ? usedFallback ? "Критерии для проверки организатором." : "Оценка GigaChat по каждому критерию."
                      : step.detail.replace(/\s*\(SHA-256\)/g, "").replace("симв..", "симв.")
                    : step.detail}
                </div>

                {step.checks && step.checks.length > 0 && (
                  <ul className="mt-1.5 space-y-1 rounded-lg border border-teal-200/60 bg-white/80 p-2">
                    {step.checks.map((chk, idx) => (
                      <li key={idx} className="flex items-start gap-1.5 text-[11px] leading-snug">
                        {chk.status === "pass" && (
                          <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[var(--kzn-green)]" />
                        )}
                        {(chk.status === "warn" || chk.status === "uncertain") && (
                          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[var(--kzn-warn)]" />
                        )}
                        {chk.status === "fail" && (
                          <XCircle className="mt-0.5 h-3 w-3 shrink-0 text-[var(--kzn-danger)]" />
                        )}
                        <span className="text-slate-700">
                          <span className="font-semibold text-slate-800">{chk.label}:</span> {chk.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

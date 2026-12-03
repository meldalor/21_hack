import { useState } from "react";
import { Check, RotateCcw, X, CheckSquare } from "lucide-react";
import { api } from "../../api/client";
import type { Submission } from "../../types";
import { AgentTraceBox } from "../AgentTraceBox";

interface Props {
  submissions: Submission[];
  onReviewed: (message: string) => Promise<void>;
}

export function ReportsQueueTab({ submissions, onReviewed }: Props) {
  const [comments, setComments] = useState<Record<number, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const pending = submissions.filter((s) => s.status === "pending_organizer");

  const handleAction = async (subId: number, decision: "approved" | "needs_revision" | "rejected") => {
    const comment = (comments[subId] ?? "").trim();
    if ((decision === "needs_revision" || decision === "rejected") && !comment) {
      setFieldErrors((prev) => ({
        ...prev,
        [subId]: "Укажите причину возврата на доработку или отклонения.",
      }));
      return;
    }

    setFieldErrors((prev) => {
      const copy = { ...prev };
      delete copy[subId];
      return copy;
    });

    setBusyId(subId);
    try {
      const res = await api.reviewSubmission(subId, decision, comment);
      const msg =
        decision === "approved"
          ? res.points_awarded > 0
            ? `Отчёт #${subId} подтверждён — жителю начислено +${res.points_awarded} б.`
            : `Отчёт #${subId} подтверждён. ${res.award_message}`
          : decision === "needs_revision"
          ? `Отчёт #${subId} возвращён жителю на доработку.`
          : `Отчёт #${subId} отклонён.`;
      await onReviewed(msg);
    } catch (err) {
      setFieldErrors((prev) => ({
        ...prev,
        [subId]: err instanceof Error ? err.message : "Ошибка при сохранении решения",
      }));
    } finally {
      setBusyId(null);
    }
  };

  if (pending.length === 0) {
    return (
      <div className="kzn-card p-8 text-center text-sm text-slate-500">
        Очередь отчётов пуста — все ручные отчёты по вашим заданиям проверены (а мини-опросы, коды и неполные
        отчёты система обработала автоматически).
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {pending.map((sub) => (
        <article key={sub.id} className="kzn-card p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Отчёт #{sub.id} · {sub.task_title}
              </h3>
              <div className="text-xs text-slate-500">
                Житель: {sub.resident_name} · Награда за подтверждение: +{sub.task_points} б.
              </div>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            {/* Left: Criteria + Report text + Photo */}
            <div className="space-y-3 lg:col-span-7">
              {sub.task_criteria.length > 0 && (
                <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3 text-xs">
                  <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-[var(--kzn-navy)]">
                    <CheckSquare className="h-3.5 w-3.5 text-[var(--kzn-blue)]" />
                    Критерии проверки задания
                  </div>
                  <ul className="list-disc space-y-1 pl-4 text-slate-700">
                    {sub.task_criteria.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <div className="mb-1 text-xs font-semibold text-slate-600">Текст отчёта жителя</div>
                <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-800">{sub.report_text}</p>
              </div>

              {sub.photo_url && (
                <div>
                  <div className="mb-1 text-xs font-semibold text-slate-600">Приложенное фото</div>
                  <img
                    src={sub.photo_url}
                    alt="Фото отчёта жителя"
                    className="max-h-60 rounded-xl border border-slate-200 object-cover"
                  />
                </div>
              )}
            </div>

            {/* Right: GigaChat / AI Recommendation */}
            <div className="lg:col-span-5">
              <AgentTraceBox
                title="Рекомендация GigaChat / ИИ-агента"
                summary={sub.ai_summary}
                verdict={sub.ai_verdict}
                confidence={sub.ai_confidence}
                trace={sub.ai_trace}
                defaultOpen
              />
            </div>
          </div>

          {/* Comment + Actions */}
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <input
              type="text"
              value={comments[sub.id] ?? ""}
              onChange={(e) => {
                setComments((prev) => ({ ...prev, [sub.id]: e.target.value }));
                setFieldErrors((prev) => {
                  const copy = { ...prev };
                  delete copy[sub.id];
                  return copy;
                });
              }}
              placeholder="Причина возврата/отклонения (обязательна) или комментарий при подтверждении"
              className={`w-full rounded-xl border px-3 py-2 text-xs focus:outline-none ${
                fieldErrors[sub.id] ? "border-red-400" : "border-slate-300 focus:border-[var(--kzn-blue)]"
              }`}
            />
            {fieldErrors[sub.id] && (
              <p className="text-xs font-medium text-red-600">{fieldErrors[sub.id]}</p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={busyId === sub.id}
                onClick={() => handleAction(sub.id, "approved")}
                className="kzn-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
              >
                <Check className="h-4 w-4" />
                Подтвердить
              </button>
              <button
                type="button"
                disabled={busyId === sub.id}
                onClick={() => handleAction(sub.id, "needs_revision")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-100 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-200 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Вернуть на доработку
              </button>
              <button
                type="button"
                disabled={busyId === sub.id}
                onClick={() => handleAction(sub.id, "rejected")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-100 px-4 py-2 text-xs font-semibold text-red-800 hover:bg-red-200 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
                Отклонить
              </button>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

import { Clock, ArrowRight, Compass, AlertCircle, CheckCircle2, ShieldAlert } from "lucide-react";
import type { ParticipationBucket, ParticipationItem, ParticipationsResponse } from "../../types";
import { formatKazanDateTime, formatPointsLabel } from "../../utils/taskFormat";

interface Props {
  data: ParticipationsResponse | null;
  activeTab: ParticipationBucket;
  onTabChange: (tab: ParticipationBucket) => void;
  onOpenTask: (taskId: number, fromBucket: ParticipationBucket) => void;
  onGoToCatalog: () => void;
}

const TAB_META: { key: ParticipationBucket; label: string }[] = [
  { key: "in_progress", label: "В работе" },
  { key: "in_review", label: "На проверке" },
  { key: "archive", label: "Архив" },
];

const STATUS_DISPLAY: Record<string, { label: string; cls: string }> = {
  in_progress: { label: "В работе", cls: "bg-[#E4EAF5] text-[#2863D8]" },
  needs_revision: { label: "На доработке", cls: "bg-amber-100 text-amber-900" },
  pending_organizer: { label: "На проверке", cls: "bg-blue-100 text-blue-800" },
  escalated_moderator: { label: "У модератора", cls: "bg-purple-100 text-purple-800" },
  approved: { label: "Выполнено", cls: "bg-emerald-100 text-emerald-800" },
  rejected: { label: "Отклонено", cls: "bg-[#FFF4EF] text-[#C2410C]" },
  expired: { label: "Приём отчётов завершён", cls: "bg-slate-200 text-slate-700" },
  cancelled: { label: "Отменено", cls: "bg-slate-200 text-slate-700" },
};

function getDateLabel(item: ParticipationItem): string {
  if (item.bucket === "in_progress") {
    return `Срок выполнения: до ${formatKazanDateTime(item.relevant_date)} (Казань, UTC+3)`;
  }
  if (item.bucket === "in_review") {
    return `Отчёт отправлен: ${formatKazanDateTime(item.relevant_date)} (Казань, UTC+3)`;
  }
  if (item.effective_status === "expired") {
    if (item.task.status === "completed") {
      return "Задание завершено организатором";
    }
    return `Срок истёк: ${formatKazanDateTime(item.relevant_date)} (Казань, UTC+3)`;
  }
  return `Завершено: ${formatKazanDateTime(item.relevant_date)} (Казань, UTC+3)`;
}

function getActionLabel(item: ParticipationItem): string {
  if (item.bucket === "in_progress") {
    return item.effective_status === "needs_revision" ? "Исправить отчёт" : "Продолжить";
  }
  if (item.bucket === "in_review") {
    return "Посмотреть отчёт";
  }
  return "Посмотреть итог";
}

export function MyTasksView({ data, activeTab, onTabChange, onOpenTask, onGoToCatalog }: Props) {
  const items: ParticipationItem[] = data ? data[activeTab] : [];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-[var(--kzn-navy)]">Мои задания</h1>

      {/* 3 tabs */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--kzn-surface)] p-1.5 border border-[var(--kzn-border)]">
        {TAB_META.map((t) => {
          const count = data?.counts[t.key] ?? 0;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => onTabChange(t.key)}
              className={`flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-semibold transition sm:text-sm ${
                active
                  ? "bg-[var(--kzn-blue)] text-white"
                  : "text-[var(--kzn-navy)] hover:bg-[var(--kzn-cell-hover)]"
              }`}
            >
              <span className="truncate">{t.label}</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                  active ? "bg-white/20 text-white" : "bg-[var(--kzn-secondary-bg)] text-[var(--kzn-navy)]"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Empty states */}
      {items.length === 0 ? (
        <div className="kzn-card p-8 text-center space-y-3">
          <p className="text-sm text-[var(--kzn-muted)]">
            {activeTab === "in_progress"
              ? "У вас пока нет заданий в работе."
              : activeTab === "in_review"
              ? "Отчётов на проверке пока нет."
              : "Завершённых заданий в архиве пока нет."}
          </p>
          {activeTab === "in_progress" && (
            <button
              type="button"
              onClick={onGoToCatalog}
              className="kzn-btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-sm"
            >
              <Compass className="h-4 w-4" />
              <span>Найти задание</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const st = STATUS_DISPLAY[item.effective_status] ?? {
              label: item.effective_status,
              cls: "bg-slate-100 text-slate-700",
            };
            const comment = item.latest_submission?.reviewer_comment;

            return (
              <article key={item.id} className="kzn-card p-4 sm:p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold ${st.cls}`}>
                        {item.effective_status === "escalated_moderator" && <ShieldAlert className="h-3.5 w-3.5" />}
                        {item.effective_status === "approved" && <CheckCircle2 className="h-3.5 w-3.5" />}
                        {st.label}
                      </span>
                      {item.bucket === "archive" && item.points_awarded > 0 && (
                        <span className="rounded bg-[var(--kzn-green-soft)] px-2 py-0.5 text-xs font-bold text-[var(--kzn-green)]">
                          +{formatPointsLabel(item.points_awarded)}
                        </span>
                      )}
                    </div>
                    <h2 className="mt-2 break-words text-base font-semibold text-[var(--kzn-navy)]">
                      {item.task.title}
                    </h2>
                  </div>

                  {item.bucket !== "archive" && (
                    <div className="shrink-0 rounded-lg bg-[var(--kzn-green-soft)] px-2.5 py-1 text-xs font-bold text-[var(--kzn-green)]">
                      +{formatPointsLabel(item.task.points)}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 text-xs text-[var(--kzn-muted)]">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--kzn-blue)]" />
                  <span>{getDateLabel(item)}</span>
                </div>

                {/* Revision remark or rejection reason */}
                {comment && (item.effective_status === "needs_revision" || item.effective_status === "rejected") && (
                  <div
                    className={`flex items-start gap-2 rounded-lg p-3 text-xs ${
                      item.effective_status === "needs_revision"
                        ? "bg-amber-50 text-amber-950 border border-amber-200"
                        : "bg-[#FFF4EF] text-[#9A3412] border border-orange-200"
                    }`}
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <span className="font-semibold">
                        {item.effective_status === "needs_revision" ? "Замечание: " : "Причина отклонения: "}
                      </span>
                      {comment}
                    </div>
                  </div>
                )}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenTask(item.task_id, activeTab)}
                    className={
                      item.bucket === "in_progress"
                        ? "kzn-btn-primary inline-flex w-full items-center justify-center gap-1.5 py-2.5 text-sm sm:w-auto sm:px-5"
                        : "kzn-btn-secondary inline-flex w-full items-center justify-center gap-1.5 py-2.5 text-sm sm:w-auto sm:px-5"
                    }
                  >
                    <span>{getActionLabel(item)}</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

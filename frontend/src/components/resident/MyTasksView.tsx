import { AlertCircle, ChevronRight, Compass, Globe, MapPin } from "lucide-react";
import type { ParticipationBucket, ParticipationItem, ParticipationsResponse } from "../../types";
import { myTasksPath } from "../../navigation";
import { formatPointsLabel, formatShortLocation } from "../../utils/taskFormat";

interface Props {
  data: ParticipationsResponse | null;
  activeTab: ParticipationBucket;
  onTabChange: (tab: ParticipationBucket) => void;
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

function getActionLabel(item: ParticipationItem): string {
  if (item.bucket === "in_progress") {
    return item.effective_status === "needs_revision" ? "Исправить отчёт" : "Продолжить";
  }
  if (item.bucket === "in_review") {
    return "Посмотреть отчёт";
  }
  return "Посмотреть итог";
}

export function MyTasksView({ data, activeTab, onTabChange, onGoToCatalog }: Props) {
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
            const rejectionReason = item.effective_status === "rejected" ? item.latest_submission?.reviewer_comment : null;
            const points = item.bucket === "archive" ? item.points_awarded : item.task.points;
            const LocationIcon = item.task.location_type === "online" ? Globe : MapPin;
            const titleId = `my-task-title-${item.id}`;
            const actionId = `my-task-action-${item.id}`;

            return (
              <article key={item.id}>
                <a
                  href={myTasksPath(activeTab, item.task_id)}
                  aria-labelledby={`${titleId} ${actionId}`}
                  className="kzn-card group block min-w-0 space-y-2.5 p-4 transition hover:bg-[var(--kzn-cell-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--kzn-blue)] sm:p-5"
                >
                  <h2 id={titleId} className="break-words text-lg leading-tight font-semibold text-[var(--kzn-navy)] group-hover:text-[var(--kzn-blue)] sm:text-xl">
                    {item.task.title}
                  </h2>

                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 text-sm">
                    <p className="flex min-w-0 flex-1 basis-36 items-start gap-1.5 text-slate-600">
                      <LocationIcon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
                      <span className="min-w-0 break-words">{formatShortLocation(item.task)}</span>
                    </p>
                    {(item.bucket !== "archive" || points > 0) && (
                      <p className="shrink-0 font-semibold text-emerald-800">+{formatPointsLabel(points)}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`rounded px-2 py-0.5 text-xs font-semibold ${st.cls}`}>{st.label}</span>
                    <span id={actionId} className="inline-flex items-center gap-1 px-2 py-2 text-sm font-semibold text-[var(--kzn-blue)]">
                      {getActionLabel(item)}
                      <ChevronRight aria-hidden="true" className="h-4 w-4" />
                    </span>
                  </div>

                  {rejectionReason && (
                    <div className="flex items-start gap-2 border-l-2 border-orange-300 py-1 pl-2.5 text-xs text-[#9A3412]">
                      <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                      <p className="min-w-0 break-words">{rejectionReason}</p>
                    </div>
                  )}
                </a>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

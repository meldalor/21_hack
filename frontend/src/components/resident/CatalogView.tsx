import { Clock, MapPin, Timer, Globe, Layers, ChevronRight } from "lucide-react";
import type { Task } from "../../types";
import {
  formatDuration,
  formatKazanDateTime,
  formatPointsLabel,
  formatShortLocation,
} from "../../utils/taskFormat";
import { KazanMap } from "./KazanMap";

export type CatalogFilter = "all" | "address" | "multi" | "online";

interface Props {
  tasks: Task[];
  filter: CatalogFilter;
  onFilterChange: (next: CatalogFilter) => void;
  onOpenTask: (taskId: number) => void;
  participationMap: Record<number, string>;
}

const FILTERS: { value: CatalogFilter; label: string }[] = [
  { value: "all", label: "Все" },
  { value: "address", label: "По адресу" },
  { value: "multi", label: "В нескольких местах" },
  { value: "online", label: "Онлайн" },
];

const STATUS_BADGE: Record<string, { text: string; cls: string }> = {
  in_progress: { text: "В работе", cls: "bg-[#E4EAF5] text-[#2863D8]" },
  needs_revision: { text: "На доработке", cls: "bg-amber-100 text-amber-900" },
  pending_organizer: { text: "На проверке", cls: "bg-blue-100 text-blue-800" },
  escalated_moderator: { text: "У модератора", cls: "bg-purple-100 text-purple-800" },
  approved: { text: "Выполнено", cls: "bg-emerald-100 text-emerald-800" },
};

export function CatalogView({ tasks, filter, onFilterChange, onOpenTask, participationMap }: Props) {
  const filteredTasks = tasks.filter((task) => {
    if (filter === "all") return true;
    return task.location_type === filter;
  });

  const hideMap = filter === "online";

  return (
    <div className="space-y-4">
      {/* Header & filter row above both columns */}
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold text-[var(--kzn-navy)]">Задания</h1>
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((item) => {
            const active = filter === item.value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => onFilterChange(item.value)}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                  active
                    ? "bg-[var(--kzn-blue)] text-white shadow-xs"
                    : "bg-[var(--kzn-secondary-bg)] text-[var(--kzn-navy)] hover:bg-[var(--kzn-secondary-hover)]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Responsive layout: Mobile 1 col (map 240px -> list, collapsed for Online); Desktop list left, sticky map right */}
      <div className={hideMap ? "space-y-3" : "flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-5"}>
        {/* Map block: first on mobile (240px), right sticky column on desktop */}
        {!hideMap && (
          <div className="order-1 lg:order-2 lg:col-span-5 lg:sticky lg:top-20">
            <KazanMap
              tasks={filteredTasks}
              heightClass="h-[240px] lg:h-[520px]"
              onOpenTask={onOpenTask}
            />
          </div>
        )}

        {/* List block */}
        <div className={hideMap ? "grid gap-3 md:grid-cols-2" : "order-2 space-y-3 lg:order-1 lg:col-span-7"}>
          {filteredTasks.length === 0 ? (
            <div className="kzn-card p-8 text-center text-sm text-[var(--kzn-muted)]">
              По выбранному фильтру заданий пока нет.
            </div>
          ) : (
            filteredTasks.map((task) => {
              const duration = formatDuration(task.duration_minutes);
              const pStatus = participationMap[task.id];
              const badge = pStatus ? STATUS_BADGE[pStatus] : null;
              const LocIcon =
                task.location_type === "online"
                  ? Globe
                  : task.location_type === "multi"
                  ? Layers
                  : MapPin;

              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onOpenTask(task.id)}
                  className="kzn-card group block w-full min-w-0 p-4 text-left transition hover:bg-[var(--kzn-cell-hover)] sm:p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded bg-[var(--kzn-label-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--kzn-navy)]">
                          <LocIcon className="h-3 w-3 shrink-0 text-[var(--kzn-blue)]" />
                          <span className="truncate">
                            {task.location_type === "online"
                              ? "Онлайн"
                              : task.location_type === "multi"
                              ? "Несколько мест"
                              : "По адресу"}
                          </span>
                        </span>
                        {badge && (
                          <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                            {badge.text}
                          </span>
                        )}
                      </div>

                      <h2 className="mt-2 break-words text-base font-semibold leading-snug text-[var(--kzn-navy)] group-hover:text-[var(--kzn-blue)]">
                        {task.title}
                      </h2>
                    </div>

                    <div className="shrink-0 rounded-lg bg-[var(--kzn-green-soft)] px-2.5 py-1.5 text-right">
                      <div className="text-sm font-bold text-[var(--kzn-green)]">
                        +{formatPointsLabel(task.points)}
                      </div>
                    </div>
                  </div>

                  {/* Short address or zone (hidden for online so «Онлайн» isn't duplicated below badge) */}
                  {task.location_type !== "online" && (
                    <div className="mt-2.5 flex items-start gap-1.5 text-xs text-[var(--kzn-muted)]">
                      <LocIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--kzn-blue)]" />
                      <span className="break-words text-[var(--kzn-navy)]">{formatShortLocation(task)}</span>
                    </div>
                  )}

                  {/* Deadline & optional duration */}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-[var(--kzn-muted)]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="inline-flex items-center gap-1 rounded bg-[var(--kzn-label-time)] px-2 py-0.5 text-[var(--kzn-navy)]">
                        <Clock className="h-3 w-3 text-[var(--kzn-blue)]" />
                        До {formatKazanDateTime(task.report_deadline_at)}
                      </span>
                      {duration && (
                        <span className="inline-flex items-center gap-1">
                          <Timer className="h-3 w-3" />
                          {duration}
                        </span>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--kzn-blue)]">
                      <span>Подробнее</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

import type { RefObject } from "react";
import { ChevronRight, Globe, MapPin } from "lucide-react";
import type { Task } from "../../types";
import { catalogPath, type CatalogFilter } from "../../navigation";
import { formatPointsLabel, formatShortLocation } from "../../utils/taskFormat";
import { KazanMap } from "./KazanMap";

interface Props {
  listRef: RefObject<HTMLElement>;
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

export function CatalogView({ listRef, tasks, filter, onFilterChange, onOpenTask, participationMap }: Props) {
  const filteredTasks = filter === "all" ? tasks : tasks.filter((task) => task.location_type === filter);
  const hideMap = filter === "online";

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold text-[var(--kzn-navy)]">Задания</h1>
        <div role="group" aria-label="Формат задания" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {FILTERS.map((item) => {
            const active = filter === item.value;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  if (active) return;
                  onFilterChange(item.value);
                }}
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

      <div className={`grid gap-4 lg:h-[max(20rem,calc(100dvh-16.5rem))] lg:grid-rows-[minmax(0,1fr)] lg:gap-5 ${
        hideMap ? "" : "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
      }`}>
        {!hideMap && (
          <div className="min-h-0 min-w-0">
            <KazanMap
              tasks={filteredTasks}
              heightClass="h-60 sm:h-72 lg:h-full"
              onOpenTask={onOpenTask}
            />
          </div>
        )}

        <section
          ref={listRef}
          aria-label="Список заданий"
          tabIndex={0}
          className="min-h-0 min-w-0 max-h-[60dvh] overflow-y-auto rounded-xl pr-2 pb-1 [scrollbar-gutter:stable] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--kzn-blue)] lg:max-h-none lg:overscroll-y-contain"
        >
          {filteredTasks.length === 0 ? (
            <div className="kzn-card p-8 text-center text-sm text-[var(--kzn-muted)]">
              По выбранному фильтру заданий пока нет.
            </div>
          ) : (
            <div className={`grid gap-3 ${hideMap ? "md:grid-cols-[repeat(auto-fit,minmax(22rem,1fr))]" : ""}`}>
              {filteredTasks.map((task) => {
                const badge = STATUS_BADGE[participationMap[task.id]];
                const LocationIcon = task.location_type === "online" ? Globe : MapPin;

                return (
                  <article key={task.id} className="kzn-card group relative min-w-0 overflow-hidden transition hover:bg-[var(--kzn-cell-hover)]">
                    <h2 className="text-lg font-semibold leading-tight sm:text-xl">
                      <a
                        href={catalogPath(filter, task.id)}
                        className="flex w-full items-start justify-between gap-2 px-4 pt-4 text-left text-[var(--kzn-navy)] after:absolute after:inset-0 group-hover:text-[var(--kzn-blue)] focus-visible:outline-none focus-visible:after:rounded-2xl focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-[var(--kzn-blue)] sm:px-5"
                      >
                        <span className="min-w-0 break-words">{task.title}</span>
                        <ChevronRight aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[var(--kzn-blue)]" />
                      </a>
                    </h2>
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-2.5 pb-4 text-sm sm:px-5">
                      <p className="flex min-w-0 flex-1 basis-36 items-start gap-1.5 text-slate-600">
                        <LocationIcon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
                        <span className="min-w-0 break-words">{formatShortLocation(task)}</span>
                      </p>
                      <p className="shrink-0 font-semibold text-emerald-800">+{formatPointsLabel(task.points)}</p>
                      {badge && (
                        <p className="w-full">
                          <span className={`rounded px-2 py-0.5 text-xs font-semibold ${badge.cls}`}>{badge.text}</span>
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

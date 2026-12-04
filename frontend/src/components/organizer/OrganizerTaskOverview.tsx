import { CalendarDays, MapPin, Users } from "lucide-react";
import type { Task } from "../../types";
import {
  formatDuration,
  formatKazanDateTime,
  formatPointsLabel,
  formatScheduleSummary,
  formatShortLocation,
} from "../../utils/taskFormat";

const STATUS: Record<Task["status"], { label: string; color: string }> = {
  approved: { label: "Опубликовано", color: "text-emerald-800" },
  pending_moderation: { label: "На модерации", color: "text-amber-900" },
  rejected: { label: "Возвращено на доработку", color: "text-red-800" },
  completed: { label: "Завершено", color: "text-slate-600" },
};

interface Props {
  task: Task;
  onOpen?: () => void;
}

export function OrganizerTaskOverview({ task, onOpen }: Props) {
  const status = STATUS[task.status] ?? STATUS.pending_moderation;
  const deadline = formatKazanDateTime(task.report_deadline_at || task.deadline);
  const duration = formatDuration(task.duration_minutes);

  return (
    <header>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-52">
          <h2 className={`text-xl leading-tight font-bold text-[var(--kzn-navy)] ${onOpen ? "sm:text-[22px]" : "sm:text-[30px]"}`}>
            {onOpen ? (
              <button
                type="button"
                onClick={onOpen}
                className="rounded-sm text-left hover:text-[var(--kzn-blue)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--kzn-blue)]"
              >
                {task.title}
              </button>
            ) : task.title}
          </h2>
          <p className={`mt-2 flex items-center gap-1.5 text-xs font-semibold ${status.color}`}>
            <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
            {task.status === "approved" && task.auto_moderated ? "Опубликовано автоматически" : status.label}
          </p>
        </div>
        <p className="shrink-0 pt-0.5 text-base font-semibold text-emerald-800 sm:text-lg">
          {formatPointsLabel(task.points)}
        </p>
      </div>

      <dl className="mt-4 grid gap-x-6 gap-y-3 border-t border-[var(--kzn-border)] pt-3 text-sm text-slate-700 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
        <div>
          <dt className="sr-only">Место</dt>
          <dd className="flex items-start gap-2">
            <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
            <span>{formatShortLocation(task)}</span>
          </dd>
        </div>
        <div>
          <dt className="sr-only">Срок</dt>
          <dd className="flex items-start gap-2">
            <CalendarDays aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
            <div>
              {task.schedule_mode === "fixed" && task.event_start_at && <div>{formatScheduleSummary(task)}</div>}
              <div>{deadline ? `Отчёт до ${deadline}` : "Без срока"}</div>
            </div>
          </dd>
        </div>
        {(task.max_participants || duration) && (
          <div>
            <dt className="sr-only">Участие</dt>
            <dd className="flex items-start gap-2">
              <Users aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
              <div>
                {task.max_participants && <div>До {task.max_participants} участников</div>}
                {duration && <div>{duration}</div>}
              </div>
            </dd>
          </div>
        )}
      </dl>
    </header>
  );
}

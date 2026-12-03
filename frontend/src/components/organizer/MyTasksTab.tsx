import { Edit3, MapPin, Clock, Users, Camera, CheckCircle2, AlertTriangle, Hourglass } from "lucide-react";
import type { Task } from "../../types";
import {
  formatDuration,
  formatKazanDateTime,
  formatLocationSummary,
  formatScheduleSummary,
} from "../../utils/taskFormat";

interface Props {
  tasks: Task[];
  onEditRejected: (task: Task) => void;
  onCreateNew: () => void;
}

const STATUS_META: Record<string, { text: string; cls: string; icon: typeof Hourglass }> = {
  pending_moderation: { text: "На модерации", cls: "bg-amber-100 text-amber-900", icon: Hourglass },
  approved: { text: "Опубликовано", cls: "bg-emerald-100 text-emerald-800", icon: CheckCircle2 },
  rejected: { text: "Возвращено на доработку", cls: "bg-red-100 text-red-800", icon: AlertTriangle },
};

export function MyTasksTab({ tasks, onEditRejected, onCreateNew }: Props) {
  if (tasks.length === 0) {
    return (
      <div className="kzn-card p-8 text-center space-y-3">
        <p className="text-sm text-slate-600">У организатора пока нет созданных заданий.</p>
        <button type="button" onClick={onCreateNew} className="kzn-btn-primary px-4 py-2 text-sm">
          Создать первое задание
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {tasks.map((task) => {
        const st = STATUS_META[task.status] ?? STATUS_META.pending_moderation;
        const StatusIcon = st.icon;
        const dur = formatDuration(task.duration_minutes);

        return (
          <article key={task.id} className="kzn-card p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.cls}`}>
                    <StatusIcon className="h-3.5 w-3.5" />
                    {st.text}
                  </span>
                  {task.status === "pending_moderation" && (
                    <span className="text-xs text-slate-500">Житель увидит задание после согласования</span>
                  )}
                </div>
                <h3 className="mt-1.5 text-base font-bold text-slate-900">
                  #{task.id} · {task.title}
                </h3>
              </div>

              <div className="rounded-xl bg-[var(--kzn-green-soft)] px-3 py-1.5 text-right">
                <div className="text-base font-bold text-[var(--kzn-green)]">+{task.points} б.</div>
                <div className="text-[11px] text-emerald-700">
                  {task.is_one_time ? "одноразовое" : "многоразовое"}
                </div>
              </div>
            </div>

            <div className="grid gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-700 sm:grid-cols-2">
              <div className="flex items-start gap-1.5">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--kzn-blue)]" />
                <span>{formatLocationSummary(task)}</span>
              </div>
              <div className="flex items-start gap-1.5">
                <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--kzn-teal-dark)]" />
                <div>
                  <div>{formatScheduleSummary(task)}</div>
                  <div className="text-slate-500">
                    Отчёт до: {formatKazanDateTime(task.report_deadline_at)} (Казань, UTC+3)
                    {dur ? ` · ${dur}` : ""}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {task.requires_photo && (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 font-medium text-blue-800">
                  <Camera className="h-3 w-3" /> Требуется фото
                </span>
              )}
              {task.max_participants && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                  <Users className="h-3 w-3" /> Лимит мест: {task.max_participants}
                </span>
              )}
              {task.address_verified_source === "demo_directory" && (
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700">
                  Подтверждено по демосправочнику
                </span>
              )}
            </div>

            {task.criteria.length > 0 && (
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-slate-800">Критерии проверки: </span>
                {task.criteria.join(" · ")}
              </div>
            )}

            {task.offline_codes.length > 0 && (
              <div className="text-xs text-slate-500">
                <span className="font-semibold text-slate-700">Одноразовые коды: </span>
                {task.offline_codes.map((c) => `${c.code}${c.used_by ? " (погашен)" : ""}`).join(", ")}
              </div>
            )}

            {task.moderation_comment && (
              <div
                className={`rounded-xl border p-3 text-xs ${
                  task.status === "rejected"
                    ? "border-red-200 bg-red-50 text-red-900"
                    : "border-slate-200 bg-white text-slate-700"
                }`}
              >
                <span className="font-semibold">Замечание модератора: </span>
                {task.moderation_comment}
              </div>
            )}

            {task.status === "rejected" && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onEditRejected(task)}
                  className="kzn-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Открыть, исправить и отправить повторно
                </button>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

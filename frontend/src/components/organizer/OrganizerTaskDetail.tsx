import { useState } from "react";
import {
  ArrowLeft,
  Edit3,
  CheckCircle2,
  Flag,
  MapPin,
  Clock,
  Timer,
  Camera,
  Users,
  BookOpen,
  Info,
  AlertTriangle,
  Hourglass,
  Inbox,
} from "lucide-react";
import type { Submission, Task } from "../../types";
import {
  formatDurationHuman,
  formatLocationSummary,
  formatPointsLabel,
  formatReportAcceptHuman,
  formatStartTimeHuman,
  formatVerificationMode,
} from "../../utils/taskFormat";
import { AgentTraceBox } from "../AgentTraceBox";

interface Props {
  task: Task;
  submissions: Submission[];
  onBack: () => void;
  onEdit: (task: Task) => void;
  onComplete: (task: Task) => Promise<void>;
  onOpenReports: (taskId: number) => void;
}

const STATUS_META: Record<string, { text: string; cls: string; icon: typeof Hourglass }> = {
  pending_moderation: { text: "На модерации", cls: "bg-amber-100 text-amber-900", icon: Hourglass },
  approved: { text: "Опубликовано", cls: "bg-emerald-100 text-emerald-800", icon: CheckCircle2 },
  rejected: { text: "Возвращено на доработку", cls: "bg-red-100 text-red-800", icon: AlertTriangle },
  completed: { text: "Завершено", cls: "bg-slate-200 text-slate-800", icon: Flag },
};

export function OrganizerTaskDetail({
  task,
  submissions,
  onBack,
  onEdit,
  onComplete,
  onOpenReports,
}: Props) {
  const [confirmingComplete, setConfirmingComplete] = useState(false);
  const [completing, setCompleting] = useState(false);

  const st = STATUS_META[task.status] ?? STATUS_META.pending_moderation;
  const StatusIcon = st.icon;
  const durationHuman = formatDurationHuman(task.duration_minutes);

  const taskSubs = submissions.filter((s) => s.task_id === task.id);
  const pendingCount = taskSubs.filter((s) => s.status === "pending_organizer").length;
  const approvedCount = taskSubs.filter((s) => s.status === "approved").length;

  const handleConfirmComplete = async () => {
    setCompleting(true);
    try {
      await onComplete(task);
      setConfirmingComplete(false);
    } finally {
      setCompleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Header & actions */}
      <section className="kzn-card p-5 sm:p-6 space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--kzn-blue)] hover:underline sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Назад к «Моим заданиям»</span>
        </button>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.cls}`}>
                <StatusIcon className="h-3.5 w-3.5" />
                {st.text}
              </span>
              <span className="text-xs text-[var(--kzn-muted)]">Задание #{task.id}</span>
            </div>
            <h2 className="text-xl font-bold text-[var(--kzn-navy)]">{task.title}</h2>
          </div>

          <div className="shrink-0 rounded-xl bg-[var(--kzn-green-soft)] px-4 py-2 text-right">
            <div className="text-lg font-bold text-[var(--kzn-green)]">+{formatPointsLabel(task.points)}</div>
            <div className="text-[11px] text-emerald-700">
              {task.is_one_time ? "одноразовое" : "многоразовое"}
            </div>
          </div>
        </div>

        {/* Summary stats for this task */}
        <div className="grid grid-cols-3 gap-3 rounded-xl bg-[var(--kzn-bg)] p-3 text-center text-xs">
          <div>
            <div className="text-lg font-bold text-[var(--kzn-navy)]">{taskSubs.length}</div>
            <div className="text-[var(--kzn-muted)]">Всего отчётов</div>
          </div>
          <div>
            <div className="text-lg font-bold text-[var(--kzn-blue)]">{pendingCount}</div>
            <div className="text-[var(--kzn-muted)]">Ждут проверки</div>
          </div>
          <div>
            <div className="text-lg font-bold text-[var(--kzn-green)]">{approvedCount}</div>
            <div className="text-[var(--kzn-muted)]">Подтверждено</div>
          </div>
        </div>

        {/* Organizer action buttons */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {task.status !== "completed" && (
            <button
              type="button"
              onClick={() => onEdit(task)}
              className="kzn-btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm"
            >
              <Edit3 className="h-4 w-4" />
              <span>Редактировать (отправить на модерацию)</span>
            </button>
          )}

          {pendingCount > 0 && (
            <button
              type="button"
              onClick={() => onOpenReports(task.id)}
              className="kzn-btn-secondary inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm"
            >
              <Inbox className="h-4 w-4" />
              <span>Проверить отчёты ({pendingCount})</span>
            </button>
          )}

          {task.status !== "completed" && !confirmingComplete && (
            <button
              type="button"
              onClick={() => setConfirmingComplete(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:text-sm"
            >
              <Flag className="h-4 w-4" />
              <span>Отметить завершённым</span>
            </button>
          )}
        </div>

        {confirmingComplete && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2.5">
            <div className="font-semibold">
              Завершить задание «{task.title}»? Новые жители не смогут на него записаться, а редактирование будет
              закрыто. Уже отправленные отчёты можно будет допроверить.
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={completing}
                onClick={handleConfirmComplete}
                className="rounded-lg bg-[var(--kzn-navy)] px-3.5 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {completing ? "Завершаем..." : "Да, отметить завершённым"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingComplete(false)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-semibold text-slate-700"
              >
                Отмена
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Moderation comment & AI Precheck */}
      {task.moderation_comment && (
        <div
          className={`rounded-2xl border p-4 text-sm ${
            task.status === "rejected"
              ? "border-red-200 bg-red-50 text-red-900"
              : "border-slate-200 bg-white text-slate-700"
          }`}
        >
          <span className="font-semibold">Комментарий модератора: </span>
          {task.moderation_comment}
        </div>
      )}

      {task.ai_precheck && (
        <AgentTraceBox
          title="Результат ИИ-премодерации заявки"
          summary={task.ai_precheck.summary}
          verdict={`${task.ai_precheck.verdict} · риск ${task.ai_precheck.risk_level}`}
          confidence={task.ai_precheck.confidence}
          trace={task.ai_precheck.trace}
        />
      )}

      {/* Full Task Content */}
      <section className="kzn-card p-5 sm:p-6 space-y-5 text-sm">
        <div className="grid gap-3 rounded-xl bg-[var(--kzn-bg)] p-4 sm:grid-cols-2">
          <div>
            <div className="text-xs font-semibold text-[var(--kzn-muted)]">Место и формат</div>
            <div className="mt-1 inline-flex items-start gap-1.5 font-medium text-[var(--kzn-navy)]">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
              <span>{formatLocationSummary(task)}</span>
            </div>
          </div>
          <div>
            <div className="text-xs font-semibold text-[var(--kzn-muted)]">Время проведения</div>
            <div className="mt-1 font-medium text-[var(--kzn-navy)]">{formatStartTimeHuman(task)}</div>
          </div>
          <div>
            <div className="text-xs font-semibold text-[var(--kzn-muted)]">Срок отправки отчёта</div>
            <div className="mt-1 inline-flex items-center gap-1.5 font-medium text-[var(--kzn-navy)]">
              <Clock className="h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
              <span>{formatReportAcceptHuman(task)}</span>
            </div>
          </div>
          <div>
            <div className="text-xs font-semibold text-[var(--kzn-muted)]">Способ подтверждения</div>
            <div className="mt-1 font-medium text-[var(--kzn-navy)]">
              {formatVerificationMode(task.verification_mode)}
            </div>
          </div>
          {durationHuman && (
            <div>
              <div className="text-xs font-semibold text-[var(--kzn-muted)]">Примерная длительность</div>
              <div className="mt-1 inline-flex items-center gap-1.5 font-medium text-[var(--kzn-navy)]">
                <Timer className="h-4 w-4 text-[var(--kzn-blue)]" />
                <span>{durationHuman}</span>
              </div>
            </div>
          )}
          {task.max_participants && (
            <div>
              <div className="text-xs font-semibold text-[var(--kzn-muted)]">Количество мест</div>
              <div className="mt-1 inline-flex items-center gap-1.5 font-medium text-[var(--kzn-navy)]">
                <Users className="h-4 w-4 text-[var(--kzn-blue)]" />
                <span>До {task.max_participants} участников</span>
              </div>
            </div>
          )}
        </div>

        <div>
          <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--kzn-muted)]">Описание и цель</h3>
          <p className="mt-1.5 text-[var(--kzn-navy)]">{task.description}</p>
        </div>

        {task.steps_instructions && (
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--kzn-muted)]">Как выполнить</h3>
            <p className="mt-1.5 whitespace-pre-line text-[var(--kzn-navy)]">{task.steps_instructions}</p>
          </div>
        )}

        <div>
          <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--kzn-muted)]">
            Условия выполнения и критерии проверки
          </h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--kzn-navy)]">
            {task.criteria.map((c, idx) => (
              <li key={idx}>{c}</li>
            ))}
          </ul>
          {task.requires_photo && (
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800">
              <Camera className="h-3.5 w-3.5" />
              <span>
                Фото обязательно{task.photo_requirement_note ? `: ${task.photo_requirement_note}` : ""}
              </span>
            </div>
          )}
        </div>

        {task.training_material && (
          <div className="flex items-start gap-2 rounded-xl bg-teal-50/60 p-3.5 text-xs text-teal-950">
            <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-teal-dark)]" />
            <div>
              <div className="font-semibold">Обучение перед выполнением</div>
              <p className="mt-0.5 whitespace-pre-line">{task.training_material}</p>
            </div>
          </div>
        )}

        {task.participant_note && (
          <div className="flex items-start gap-2 rounded-xl bg-[#E4EAF5]/60 p-3.5 text-xs text-[var(--kzn-navy)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
            <div>
              <div className="font-semibold">Примечание для участников</div>
              <p className="mt-0.5">{task.participant_note}</p>
            </div>
          </div>
        )}

        {task.offline_codes.length > 0 && (
          <div className="rounded-xl bg-[var(--kzn-bg)] p-3 text-xs text-[var(--kzn-navy)]">
            <span className="font-semibold">Одноразовые коды: </span>
            {task.offline_codes.map((c) => `${c.code}${c.used_by ? " (погашен)" : ""}`).join(", ")}
          </div>
        )}
      </section>
    </div>
  );
}

import { useState } from "react";
import {
  ArrowLeft,
  Edit3,
  Flag,
  Camera,
  BookOpen,
  Info,
  Inbox,
} from "lucide-react";
import type { Submission, Task } from "../../types";
import { formatVerificationMode } from "../../utils/taskFormat";
import { AgentTraceBox } from "../AgentTraceBox";
import { OrganizerTaskOverview } from "./OrganizerTaskOverview";

interface Props {
  task: Task;
  submissions: Submission[];
  onBack: () => void;
  onEdit: (task: Task) => void;
  onComplete: (task: Task) => Promise<void>;
  onOpenReports: (taskId: number) => void;
}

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
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1.5 text-sm font-semibold text-[var(--kzn-blue)] hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Мои задания
      </button>

      <section className="kzn-card space-y-4 p-5 sm:p-6">
        <OrganizerTaskOverview task={task} />

        {taskSubs.length > pendingCount && (
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
            <span>Отчётов {taskSubs.length}</span>
            {approvedCount > 0 && <span>Подтверждено {approvedCount}</span>}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {task.status !== "completed" && (
            <button
              type="button"
              onClick={() => onEdit(task)}
              className="kzn-btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm"
            >
              <Edit3 className="h-4 w-4" />
              <span>{task.status === "rejected" ? "Исправить" : "Редактировать"}</span>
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

      <section className="kzn-card p-5 sm:p-6 space-y-5 text-sm">
        <div>
          <h3 className="text-base font-semibold text-[var(--kzn-navy)]">О задании</h3>
          <p className="mt-1.5 text-[var(--kzn-navy)]">{task.description}</p>
        </div>

        {task.steps_instructions && (
          <div>
            <h3 className="text-base font-semibold text-[var(--kzn-navy)]">Как выполнить</h3>
            <p className="mt-1.5 whitespace-pre-line text-[var(--kzn-navy)]">{task.steps_instructions}</p>
          </div>
        )}

        <div>
          <h3 className="text-base font-semibold text-[var(--kzn-navy)]">Как подтвердить выполнение</h3>
          <p className="mt-1.5 text-slate-700">{formatVerificationMode(task.verification_mode)}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--kzn-navy)]">
            {task.criteria.map((c, idx) => (
              <li key={idx}>{c}</li>
            ))}
          </ul>
          <p className="mt-2 text-slate-700">
            {task.is_one_time ? "Баллы начисляются один раз." : "Задание можно выполнить повторно."}
          </p>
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

      {task.ai_precheck && (
        <AgentTraceBox
          title="Результат ИИ-премодерации заявки"
          summary={task.ai_precheck.summary}
          verdict={`${task.ai_precheck.verdict} · риск ${task.ai_precheck.risk_level}`}
          confidence={task.ai_precheck.confidence}
          trace={task.ai_precheck.trace}
        />
      )}
    </div>
  );
}

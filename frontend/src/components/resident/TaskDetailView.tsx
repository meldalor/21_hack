import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Clock,
  MapPin,
  Timer,
  Camera,
  Users,
  CheckCircle2,
  AlertCircle,
  Upload,
  KeyRound,
  Sparkles,
  BookOpen,
  Info,
  ShieldAlert,
  Play,
} from "lucide-react";
import { api } from "../../api/client";
import type { ParticipationItem, Task } from "../../types";
import {
  formatDurationHuman,
  formatKazanDateTime,
  formatLocationSummary,
  formatPointsLabel,
  formatReportAcceptHuman,
  formatStartTimeHuman,
  formatVerificationMode,
} from "../../utils/taskFormat";
import { AgentTraceBox } from "../AgentTraceBox";
import { KazanMap } from "./KazanMap";

interface Props {
  taskId: number;
  backLabel?: string;
  onBack: () => void;
  onDataChange: () => void;
}

type DetailTab = "about" | "rules" | "training";

const STATUS_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  in_progress: { label: "В работе", cls: "bg-[#E4EAF5] text-[#2863D8]" },
  needs_revision: { label: "На доработке", cls: "bg-amber-100 text-amber-900" },
  pending_organizer: { label: "На проверке", cls: "bg-blue-100 text-blue-800" },
  escalated_moderator: { label: "У модератора", cls: "bg-purple-100 text-purple-800" },
  approved: { label: "Выполнено", cls: "bg-emerald-100 text-emerald-800" },
  rejected: { label: "Отклонено", cls: "bg-[#FFF4EF] text-[#C2410C]" },
  expired: { label: "Приём отчётов завершён", cls: "bg-slate-200 text-slate-700" },
  cancelled: { label: "Отменено", cls: "bg-slate-200 text-slate-700" },
};

function getConfirmActionLabel(mode: Task["verification_mode"], isRevision: boolean): string {
  if (isRevision) return "Исправить отчёт";
  if (mode === "poll") return "Пройти опрос";
  if (mode === "code") return "Ввести код";
  return "Отправить отчёт";
}

export function TaskDetailView({ taskId, backLabel = "Назад к заданиям", onBack, onDataChange }: Props) {
  const [task, setTask] = useState<Task | null>(null);
  const [participation, setParticipation] = useState<ParticipationItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [detailTab, setDetailTab] = useState<DetailTab>("about");
  const [showSubmitForm, setShowSubmitForm] = useState(false);

  const [reportText, setReportText] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [pollAnswers, setPollAnswers] = useState<Record<string, string>>({});
  const [offlineCode, setOfflineCode] = useState("");

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "warn" | "err"; text: string } | null>(null);

  const formSectionRef = useRef<HTMLDivElement>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.getTaskDetail(taskId, 1);
      setTask(res.task);
      setParticipation(res.participation);
      if (
        res.participation &&
        (res.participation.effective_status === "in_progress" ||
          res.participation.effective_status === "needs_revision")
      ) {
        if (res.participation.latest_submission?.report_text && !reportText) {
          setReportText(res.participation.latest_submission.report_text);
        }
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Не удалось загрузить задание");
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  useEffect(() => {
    setDetailTab("about");
    setShowSubmitForm(false);
    setFeedback(null);
    setReportText("");
    setPhotoFile(null);
    setPollAnswers({});
    setOfflineCode("");
    loadDetail();
  }, [loadDetail]);

  const handleStartTask = async () => {
    if (!task) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await api.startTask(task.id, 1);
      setParticipation(res.participation);
      setShowSubmitForm(true);
      setFeedback({
        type: "ok",
        text: "Задание добавлено в «Мои задания · В работе». Теперь вы можете отправить подтверждение.",
      });
      onDataChange();
      setTimeout(() => {
        formSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
    } catch (e) {
      setFeedback({ type: "err", text: e instanceof Error ? e.message : "Не удалось начать выполнение" });
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    if (!task) return;
    setFeedback(null);
    setPhotoError(null);

    if (
      task.requires_photo &&
      (task.verification_mode === "manual" || task.verification_mode === "ai_assist") &&
      !photoFile
    ) {
      setPhotoError("Для этого задания обязательно приложить фотографию.");
      return;
    }

    setBusy(true);
    try {
      const res = await api.submitTask(task.id, {
        residentId: 1,
        reportText,
        pollAnswers: task.verification_mode === "poll" ? pollAnswers : undefined,
        submittedCode: task.verification_mode === "code" ? offlineCode : undefined,
        photo: photoFile,
      });

      const sub = res.submission;
      if (sub.status === "approved") {
        setFeedback({
          type: res.points_awarded > 0 ? "ok" : "warn",
          text:
            res.points_awarded > 0
              ? `Готово! Начислено +${formatPointsLabel(res.points_awarded)}.`
              : sub.reviewer_comment || res.award_message || "Выполнение зафиксировано.",
        });
        setShowSubmitForm(false);
      } else if (sub.status === "needs_revision" || sub.status === "rejected") {
        setFeedback({
          type: "err",
          text: sub.reviewer_comment || "Отчёт требует доработки.",
        });
      } else if (sub.status === "escalated_moderator") {
        setFeedback({
          type: "warn",
          text: sub.reviewer_comment || "Отчёт направлен модератору на проверку.",
        });
        setShowSubmitForm(false);
      } else {
        setFeedback({
          type: "ok",
          text: "Отчёт отправлен и перешёл в раздел «Мои задания · На проверке».",
        });
        setShowSubmitForm(false);
      }

      setPhotoFile(null);
      setOfflineCode("");
      await loadDetail();
      onDataChange();
    } catch (e) {
      setFeedback({ type: "err", text: e instanceof Error ? e.message : "Ошибка отправки" });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="kzn-card p-8 text-center text-sm text-[var(--kzn-muted)]">Загружаем задание...</div>;
  }

  if (loadError || !task) {
    return (
      <div className="kzn-card p-6 space-y-3 text-center">
        <p className="text-sm text-[var(--kzn-danger)]">{loadError || "Задание не найдено"}</p>
        <button type="button" onClick={onBack} className="kzn-btn-secondary px-4 py-2 text-sm">
          {backLabel}
        </button>
      </div>
    );
  }

  const hasTraining = Boolean(task.training_material && task.training_material.trim());
  const durationHuman = formatDurationHuman(task.duration_minutes);
  const statusInfo = participation ? STATUS_BADGE_MAP[participation.effective_status] : null;
  const isDeadlinePassed = Date.parse(task.report_deadline_at) < Date.now();
  const effStatus = participation?.effective_status;
  const latestSub = participation?.latest_submission ?? null;

  const canOpenConfirmForm =
    participation &&
    participation.can_submit &&
    (effStatus === "in_progress" || effStatus === "needs_revision");

  const openConfirmFormAndScroll = () => {
    setShowSubmitForm(true);
    setTimeout(() => {
      formSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-28 lg:pb-8">
      {/* Header card */}
      <section className="kzn-card p-4 sm:p-6 space-y-3.5">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--kzn-blue)] hover:underline sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{backLabel}</span>
        </button>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            {statusInfo && (
              <span className={`inline-flex items-center gap-1 rounded px-2.5 py-0.5 text-xs font-semibold ${statusInfo.cls}`}>
                {effStatus === "escalated_moderator" && <ShieldAlert className="h-3.5 w-3.5" />}
                {effStatus === "approved" && <CheckCircle2 className="h-3.5 w-3.5" />}
                {statusInfo.label}
              </span>
            )}
            <h1 className="break-words text-xl font-semibold leading-snug text-[var(--kzn-navy)] sm:text-2xl">
              {task.title}
            </h1>
          </div>

          <div className="shrink-0 rounded-xl bg-[var(--kzn-green-soft)] px-3.5 py-2 text-right">
            <div className="text-base font-bold text-[var(--kzn-green)]">
              +{formatPointsLabel(task.points)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-[var(--kzn-muted)] sm:text-sm">
          <span className="inline-flex items-center gap-1.5 text-[var(--kzn-navy)]">
            <MapPin className="h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
            <span>{formatLocationSummary(task)}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[var(--kzn-navy)]">
            <Clock className="h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
            <span>Срок: до {formatKazanDateTime(task.report_deadline_at)} (Казань, UTC+3)</span>
          </span>
        </div>
      </section>

      {/* Feedback */}
      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border p-3.5 text-sm ${
            feedback.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : feedback.type === "warn"
              ? "border-amber-200 bg-amber-50 text-amber-950"
              : "border-orange-200 bg-[#FFF4EF] text-[#9A3412]"
          }`}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Participation outcome / review status card */}
      {participation && effStatus === "approved" && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-900">
            <CheckCircle2 className="h-5 w-5 text-[var(--kzn-green)]" />
            <span>
              Задание выполнено
              {participation.points_awarded > 0
                ? ` · Начислено +${formatPointsLabel(participation.points_awarded)}`
                : ""}
            </span>
          </div>
          {latestSub?.reviewer_comment && (
            <p className="text-xs text-emerald-900/90">{latestSub.reviewer_comment}</p>
          )}
        </div>
      )}

      {participation && effStatus === "rejected" && (
        <div className="rounded-2xl border border-orange-200 bg-[#FFF4EF] p-4 space-y-1.5">
          <div className="text-sm font-bold text-[#9A3412]">Участие отклонено</div>
          {latestSub?.reviewer_comment && (
            <p className="text-xs text-[#9A3412]">{latestSub.reviewer_comment}</p>
          )}
        </div>
      )}

      {participation && effStatus === "expired" && (
        <div className="rounded-2xl border border-slate-200 bg-slate-100 p-4 text-sm font-semibold text-slate-700">
          Приём отчётов завершён — срок отправки подтверждения истёк.
        </div>
      )}

      {participation && effStatus === "needs_revision" && latestSub?.reviewer_comment && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-1.5">
          <div className="text-sm font-bold text-amber-950">Отчёт возвращён на доработку</div>
          <p className="text-xs text-amber-900">{latestSub.reviewer_comment}</p>
        </div>
      )}

      {participation && (effStatus === "pending_organizer" || effStatus === "escalated_moderator") && latestSub && (
        <section className="kzn-card p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--kzn-navy)]">Ваше отправленное подтверждение</h2>
            <span className={`rounded px-2.5 py-0.5 text-xs font-semibold ${statusInfo?.cls ?? ""}`}>
              {statusInfo?.label}
            </span>
          </div>
          {latestSub.report_text && (
            <p className="rounded-xl bg-[var(--kzn-bg)] p-3 text-sm text-[var(--kzn-navy)]">
              {latestSub.report_text}
            </p>
          )}
          {latestSub.submitted_code && (
            <div className="font-mono text-xs text-[var(--kzn-muted)]">Код: {latestSub.submitted_code}</div>
          )}
          {latestSub.photo_url && (
            <img
              src={latestSub.photo_url}
              alt="Приложенное фото"
              className="max-h-56 rounded-xl border border-[var(--kzn-border)] object-cover"
            />
          )}
          <AgentTraceBox
            title="Статус автоматической проверки"
            summary={latestSub.ai_summary}
            verdict={latestSub.ai_verdict}
            confidence={latestSub.ai_confidence}
            trace={latestSub.ai_trace}
          />
        </section>
      )}

      {/* Content Tabs: О задании | Положение о задании | [Обучение] */}
      <div className="kzn-card overflow-hidden">
        <div className="flex border-b border-[var(--kzn-border)] bg-[var(--kzn-surface)] px-2 pt-2">
          <button
            type="button"
            onClick={() => setDetailTab("about")}
            className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition sm:px-4 sm:text-sm ${
              detailTab === "about"
                ? "border-[var(--kzn-blue)] text-[var(--kzn-blue)]"
                : "border-transparent text-[var(--kzn-muted)] hover:text-[var(--kzn-navy)]"
            }`}
          >
            О задании
          </button>
          <button
            type="button"
            onClick={() => setDetailTab("rules")}
            className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition sm:px-4 sm:text-sm ${
              detailTab === "rules"
                ? "border-[var(--kzn-blue)] text-[var(--kzn-blue)]"
                : "border-transparent text-[var(--kzn-muted)] hover:text-[var(--kzn-navy)]"
            }`}
          >
            Положение о задании
          </button>
          {hasTraining && (
            <button
              type="button"
              onClick={() => setDetailTab("training")}
              className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition sm:px-4 sm:text-sm ${
                detailTab === "training"
                  ? "border-[var(--kzn-blue)] text-[var(--kzn-blue)]"
                  : "border-transparent text-[var(--kzn-muted)] hover:text-[var(--kzn-navy)]"
              }`}
            >
              Обучение
            </button>
          )}
        </div>

        <div className="p-4 sm:p-6">
          {/* TAB: О задании */}
          {detailTab === "about" && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--kzn-muted)]">
                  Описание и цель
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--kzn-navy)]">{task.description}</p>
              </div>

              {task.steps_instructions && (
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--kzn-muted)]">
                    Инструкция по шагам
                  </h2>
                  <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-[var(--kzn-navy)]">
                    {task.steps_instructions}
                  </p>
                </div>
              )}

              {/* Separate display: place & schedule time, duration, report deadline */}
              <div className="grid gap-3 rounded-xl bg-[var(--kzn-bg)] p-4 text-sm sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[var(--kzn-muted)]">Место и формат</div>
                  <div className="font-medium text-[var(--kzn-navy)]">{formatLocationSummary(task)}</div>
                </div>

                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[var(--kzn-muted)]">Время проведения</div>
                  <div className="font-medium text-[var(--kzn-navy)]">{formatStartTimeHuman(task)}</div>
                </div>

                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[var(--kzn-muted)]">Срок отправки отчёта</div>
                  <div className="font-medium text-[var(--kzn-navy)]">{formatReportAcceptHuman(task)}</div>
                </div>

                {durationHuman && (
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-[var(--kzn-muted)]">Примерная длительность</div>
                    <div className="inline-flex items-center gap-1.5 font-medium text-[var(--kzn-navy)]">
                      <Timer className="h-4 w-4 text-[var(--kzn-blue)]" />
                      <span>{durationHuman}</span>
                    </div>
                  </div>
                )}
              </div>

              {task.participant_note && (
                <div className="flex items-start gap-2.5 rounded-xl bg-[#E4EAF5]/60 p-3.5 text-xs text-[var(--kzn-navy)]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
                  <div>
                    <div className="font-semibold">Примечание для участников</div>
                    <p className="mt-0.5 leading-relaxed">{task.participant_note}</p>
                  </div>
                </div>
              )}

              {/* Compact map ONLY if task has coordinates */}
              {task.coordinates && task.coordinates.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wide text-[var(--kzn-muted)]">
                    Точка на карте Казани
                  </div>
                  <KazanMap tasks={[task]} heightClass="h-[220px]" interactivePopup={false} />
                </div>
              )}
            </div>
          )}

          {/* TAB: Положение о задании */}
          {detailTab === "rules" && (
            <div className="space-y-4 text-sm">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--kzn-muted)]">
                  Условия участия и критерии проверки
                </h2>
                {task.criteria.length > 0 ? (
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[var(--kzn-navy)]">
                    {task.criteria.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[var(--kzn-navy)]">{task.conditions}</p>
                )}
              </div>

              <div className="grid gap-3 rounded-xl bg-[var(--kzn-bg)] p-4 text-xs sm:grid-cols-2">
                <div>
                  <div className="font-semibold text-[var(--kzn-muted)]">Способ подтверждения</div>
                  <div className="mt-0.5 font-medium text-[var(--kzn-navy)]">
                    {formatVerificationMode(task.verification_mode)}
                  </div>
                </div>

                <div>
                  <div className="font-semibold text-[var(--kzn-muted)]">Кратность участия</div>
                  <div className="mt-0.5 font-medium text-[var(--kzn-navy)]">
                    {task.is_one_time
                      ? "Выполнить можно один раз (баллы начисляются единожды)"
                      : "Допускается повторное участие"}
                  </div>
                </div>

                {task.requires_photo && (
                  <div className="sm:col-span-2">
                    <div className="inline-flex items-center gap-1 font-semibold text-[var(--kzn-blue)]">
                      <Camera className="h-3.5 w-3.5" />
                      <span>Фото в отчёте обязательно</span>
                    </div>
                    {task.photo_requirement_note && (
                      <div className="mt-0.5 text-[var(--kzn-navy)]">{task.photo_requirement_note}</div>
                    )}
                  </div>
                )}

                {task.max_participants && (
                  <div>
                    <div className="inline-flex items-center gap-1 font-semibold text-[var(--kzn-muted)]">
                      <Users className="h-3.5 w-3.5" />
                      <span>Общий лимит мест</span>
                    </div>
                    <div className="mt-0.5 font-medium text-[var(--kzn-navy)]">
                      До {task.max_participants} участников
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: Обучение (only rendered if filled) */}
          {detailTab === "training" && hasTraining && (
            <div className="flex items-start gap-3 text-sm text-[var(--kzn-navy)]">
              <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-[var(--kzn-blue)]" />
              <div className="space-y-1.5">
                <h2 className="font-semibold">Памятка перед выполнением</h2>
                <p className="whitespace-pre-line leading-relaxed">{task.training_material}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Submission form (visible after «Начать выполнение» when in_progress or needs_revision) */}
      {canOpenConfirmForm && showSubmitForm && (
        <section ref={formSectionRef} className="kzn-card p-4 sm:p-6 space-y-4">
          <h2 className="text-base font-semibold text-[var(--kzn-navy)]">
            {getConfirmActionLabel(task.verification_mode, effStatus === "needs_revision")}
          </h2>

          {task.verification_mode === "poll" && (
            <div className="space-y-3">
              {task.poll_questions.map((q, idx) => (
                <div key={q.id} className="rounded-xl border border-[var(--kzn-border)] p-3.5">
                  <div className="text-sm font-semibold text-[var(--kzn-navy)]">
                    {idx + 1}. {q.question}
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {q.options.map((opt) => (
                      <label
                        key={opt}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-[var(--kzn-cell-hover)]"
                      >
                        <input
                          type="radio"
                          name={`poll-${task.id}-${q.id}`}
                          checked={pollAnswers[q.id] === opt}
                          onChange={() => setPollAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                          className="accent-[var(--kzn-blue)]"
                        />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {task.verification_mode === "code" && (
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--kzn-navy)]">
                <KeyRound className="h-4 w-4 text-[var(--kzn-blue)]" />
                Одноразовый код от координатора (демо: KZN-RUN-101)
              </label>
              <input
                type="text"
                value={offlineCode}
                onChange={(e) => setOfflineCode(e.target.value)}
                placeholder="Например: KZN-RUN-101"
                className="w-full rounded-lg border border-[var(--kzn-border)] bg-white px-3 py-2.5 text-sm uppercase focus:border-[var(--kzn-blue)] focus:outline-none"
              />
            </div>
          )}

          {(task.verification_mode === "manual" || task.verification_mode === "ai_assist") && (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[var(--kzn-navy)]">
                  Текст отчёта о выполнении
                </label>
                <textarea
                  rows={4}
                  value={reportText}
                  onChange={(e) => setReportText(e.target.value)}
                  placeholder="Опишите результат выполнения по критериям задания (от 20 символов)"
                  className="w-full rounded-lg border border-[var(--kzn-border)] bg-white p-3 text-sm focus:border-[var(--kzn-blue)] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--kzn-navy)]">
                  <Upload className="h-4 w-4 text-[var(--kzn-blue)]" />
                  <span>
                    Фотография подтверждения {task.requires_photo ? "(обязательно)" : "(опционально)"}
                  </span>
                </label>
                {task.requires_photo && task.photo_requirement_note && (
                  <p className="mb-1.5 text-xs text-[var(--kzn-muted)]">{task.photo_requirement_note}</p>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    setPhotoFile(e.target.files?.[0] ?? null);
                    setPhotoError(null);
                  }}
                  className="block w-full text-xs text-[var(--kzn-muted)] file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--kzn-secondary-bg)] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[var(--kzn-navy)] hover:file:bg-[var(--kzn-secondary-hover)]"
                />
                {photoError && <p className="mt-1 text-xs font-medium text-[var(--kzn-danger)]">{photoError}</p>}
              </div>
            </>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={handleSubmit}
            className="kzn-btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm"
          >
            <Sparkles className="h-4 w-4" />
            <span>{busy ? "Отправляем..." : getConfirmActionLabel(task.verification_mode, effStatus === "needs_revision")}</span>
          </button>
        </section>
      )}

      {/* Primary Action Bar — fixed bottom bar on mobile, normal block on desktop */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--kzn-border)] bg-white/95 px-4 py-3 shadow-[var(--kzn-shadow-l)] backdrop-blur-sm lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
        <div className="mx-auto max-w-3xl">
          {!participation && !isDeadlinePassed && (
            <button
              type="button"
              disabled={busy}
              onClick={handleStartTask}
              className="kzn-btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm"
            >
              <Play className="h-4 w-4" />
              <span>{busy ? "Сохраняем участие..." : "Начать выполнение"}</span>
            </button>
          )}

          {!participation && isDeadlinePassed && (
            <div className="rounded-lg bg-[var(--kzn-secondary-bg)] py-3 text-center text-sm font-semibold text-[var(--kzn-muted)]">
              Приём отчётов завершён
            </div>
          )}

          {canOpenConfirmForm && !showSubmitForm && (
            <button
              type="button"
              onClick={openConfirmFormAndScroll}
              className="kzn-btn-primary flex w-full items-center justify-center gap-2 py-3 text-sm"
            >
              <Sparkles className="h-4 w-4" />
              <span>{getConfirmActionLabel(task.verification_mode, effStatus === "needs_revision")}</span>
            </button>
          )}

          {participation && (effStatus === "pending_organizer" || effStatus === "escalated_moderator") && (
            <div className="rounded-lg bg-[#E4EAF5] py-3 text-center text-sm font-semibold text-[var(--kzn-blue)]">
              {effStatus === "escalated_moderator" ? "У модератора · ожидает решения" : "На проверке · ожидает решения"}
            </div>
          )}

          {participation && effStatus === "expired" && (
            <div className="rounded-lg bg-[var(--kzn-secondary-bg)] py-3 text-center text-sm font-semibold text-[var(--kzn-muted)]">
              Приём отчётов завершён
            </div>
          )}

          {participation && effStatus === "approved" && (
            <div className="rounded-lg bg-[var(--kzn-green-soft)] py-3 text-center text-sm font-bold text-[var(--kzn-green)]">
              Выполнено · +{formatPointsLabel(participation.points_awarded || task.points)}
            </div>
          )}

          {participation && effStatus === "rejected" && (
            <div className="rounded-lg bg-[#FFF4EF] py-3 text-center text-sm font-semibold text-[#C2410C]">
              Отклонено
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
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
  formatLocationSummary,
  formatPointsLabel,
  formatReportAcceptHuman,
  formatStartTimeHuman,
  formatVerificationMode,
} from "../../utils/taskFormat";
import {
  MIN_OFFLINE_CODE_LENGTH,
  MIN_REPORT_LENGTH,
  validatePhotoFile,
  validateReportText,
} from "../../utils/validation";
import { KazanMap } from "./KazanMap";

interface Props {
  taskId: number;
  residentId: number;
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

export function TaskDetailView({
  taskId,
  residentId,
  backLabel = "Назад к заданиям",
  onBack,
  onDataChange,
}: Props) {
  const [task, setTask] = useState<Task | null>(null);
  const [participation, setParticipation] = useState<ParticipationItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [detailTab, setDetailTab] = useState<DetailTab>("about");
  const [showSubmitForm, setShowSubmitForm] = useState(false);

  const [reportText, setReportText] = useState("");
  const [reportError, setReportError] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [pollAnswers, setPollAnswers] = useState<Record<string, string>>({});
  const [pollError, setPollError] = useState<string | null>(null);
  const [offlineCode, setOfflineCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "warn" | "err"; text: string } | null>(null);

  const formSectionRef = useRef<HTMLDivElement>(null);
  const reportInputRef = useRef<HTMLTextAreaElement>(null);
  const revisionNoticeRef = useRef<HTMLDivElement>(null);
  const scrollToRevisionRef = useRef(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.getTaskDetail(taskId, residentId);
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
  }, [taskId, residentId]);

  useEffect(() => {
    setDetailTab("about");
    setShowSubmitForm(false);
    setFeedback(null);
    setReportText("");
    setReportError(null);
    setPhotoFile(null);
    setPhotoError(null);
    scrollToRevisionRef.current = false;
    setPollAnswers({});
    setPollError(null);
    setOfflineCode("");
    setCodeError(null);
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (!loading && scrollToRevisionRef.current) {
      scrollToRevisionRef.current = false;
      revisionNoticeRef.current?.scrollIntoView({ block: "end" });
    }
  }, [loading]);

  const handleStartTask = async () => {
    if (!task) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await api.startTask(task.id, residentId);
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
    if (!task || busy) return;
    setFeedback(null);
    setReportError(null);
    setPhotoError(null);
    setPollError(null);
    setCodeError(null);
    const cleanReport = reportText.trim();

    if (task.verification_mode === "poll") {
      const missingCount = task.poll_questions.filter((q) => !(pollAnswers[q.id] ?? "").trim()).length;
      if (missingCount > 0) {
        setPollError(`Ответьте на все вопросы опроса (осталось: ${missingCount}).`);
        return;
      }
    } else if (task.verification_mode === "code") {
      if (offlineCode.trim().length < MIN_OFFLINE_CODE_LENGTH) {
        setCodeError(`Введите одноразовый код от координатора (минимум ${MIN_OFFLINE_CODE_LENGTH} символа).`);
        return;
      }
    } else {
      let hasError = false;
      const textErr = validateReportText(cleanReport);
      if (textErr) {
        setReportError(textErr);
        reportInputRef.current?.focus();
        hasError = true;
      }
      if (task.requires_photo && !photoFile) {
        setPhotoError("Для этого задания обязательно приложить фотографию.");
        hasError = true;
      } else if (photoFile) {
        const fileErr = validatePhotoFile(photoFile);
        if (fileErr) {
          setPhotoError(fileErr);
          hasError = true;
        }
      }
      if (hasError) return;
    }

    setBusy(true);
    try {
      const res = await api.submitTask(task.id, {
        residentId,
        reportText: cleanReport,
        pollAnswers: task.verification_mode === "poll" ? pollAnswers : undefined,
        submittedCode: task.verification_mode === "code" ? offlineCode : undefined,
        photo: photoFile,
      });

      const sub = res.submission;
      // Status cards below already display the exact outcome without duplicating banners
      if (sub.status === "approved") {
        setFeedback(
          res.points_awarded === 0
            ? {
                type: "warn",
                text: sub.reviewer_comment || res.award_message || "Выполнение зафиксировано без повторного начисления.",
              }
            : null
        );
        setShowSubmitForm(false);
      } else if (sub.status === "needs_revision" || sub.status === "rejected") {
        scrollToRevisionRef.current = sub.status === "needs_revision";
        setFeedback(null);
      } else {
        setFeedback(null);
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
                {effStatus === "approved" && task.verification_mode === "manual" && latestSub?.auto_processed
                  ? "Подтверждено автоматически"
                  : statusInfo.label}
              </span>
            )}
            <h1 className="break-words text-xl font-semibold leading-snug text-[var(--kzn-navy)] sm:text-2xl">
              {task.title}
            </h1>
            <dl className="flex flex-wrap gap-x-2 gap-y-0.5 text-sm text-slate-600">
              <dt>Организатор</dt>
              <dd className="min-w-0 break-words font-medium text-[var(--kzn-navy)]">{task.organizer_name}</dd>
            </dl>
          </div>

          <div className="shrink-0 rounded-xl bg-[var(--kzn-green-soft)] px-3.5 py-2 text-right">
            <div className="text-base font-bold text-[var(--kzn-green)]">
              +{formatPointsLabel(task.points)}
            </div>
          </div>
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
          {task.status === "completed"
            ? "Задание завершено организатором — приём отчётов закрыт."
            : "Приём отчётов завершён — срок отправки подтверждения истёк."}
        </div>
      )}

      {participation && (effStatus === "pending_organizer" || effStatus === "escalated_moderator") && latestSub && (
        <section className="kzn-card p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-[var(--kzn-navy)]">Ваше отправленное подтверждение</h2>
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
          <p className="text-xs text-[var(--kzn-muted)]">
            {effStatus === "escalated_moderator"
              ? "Отчёт передан на дополнительную проверку модератору."
              : "Отчёт отправлен и находится на проверке у организатора."}
          </p>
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
                    {task.coordinates.length === 1 ? "Точка на карте Казани" : "Места на карте Казани"}
                  </div>
                  <KazanMap tasks={[task]} heightClass="h-[220px]" interactivePopup={false} />
                  {task.location_type === "multi" && (
                    <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--kzn-navy)]">
                      {task.coordinates.filter(({ label }) => label).map(({ label, lat, lng }) => (
                        <li key={`${lat}:${lng}:${label}`}>{label}</li>
                      ))}
                    </ul>
                  )}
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
                          onChange={() => {
                            setFeedback(null);
                            setPollError(null);
                            setPollAnswers((prev) => ({ ...prev, [q.id]: opt }));
                          }}
                          className="accent-[var(--kzn-blue)]"
                        />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              {pollError && <p className="text-xs font-medium text-[var(--kzn-danger)]">{pollError}</p>}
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
                onChange={(e) => {
                  setFeedback(null);
                  setCodeError(null);
                  setOfflineCode(e.target.value);
                }}
                placeholder="Например: KZN-RUN-101"
                className={`w-full rounded-lg border bg-white px-3 py-2.5 text-sm uppercase focus:outline-none ${
                  codeError ? "border-[var(--kzn-danger)]" : "border-[var(--kzn-border)] focus:border-[var(--kzn-blue)]"
                }`}
              />
              {codeError && <p className="mt-1 text-xs font-medium text-[var(--kzn-danger)]">{codeError}</p>}
            </div>
          )}

          {task.verification_mode === "manual" && (
            <>
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor="report-text" className="text-xs font-semibold text-[var(--kzn-navy)]">
                    Текст отчёта о выполнении
                  </label>
                  <span
                    className={`text-xs font-medium ${
                      reportText.trim().replace(/\s+/g, " ").length >= MIN_REPORT_LENGTH
                        ? "text-[var(--kzn-green)]"
                        : "text-[var(--kzn-muted)]"
                    }`}
                  >
                    {reportText.trim().replace(/\s+/g, " ").length} / {MIN_REPORT_LENGTH} мин.
                  </span>
                </div>
                <textarea
                  id="report-text"
                  ref={reportInputRef}
                  aria-required="true"
                  aria-invalid={Boolean(reportError)}
                  aria-describedby={reportError ? "report-text-error" : undefined}
                  rows={4}
                  value={reportText}
                  onChange={(e) => {
                    setFeedback(null);
                    setReportError(null);
                    setReportText(e.target.value);
                  }}
                  placeholder={`Опишите результат выполнения по критериям задания (от ${MIN_REPORT_LENGTH} символов)`}
                  className={`w-full rounded-lg border bg-white p-3 text-sm focus:outline-none ${
                    reportError
                      ? "border-[var(--kzn-danger)]"
                      : "border-[var(--kzn-border)] focus:border-[var(--kzn-blue)]"
                  }`}
                />
                {reportError && (
                  <p id="report-text-error" role="alert" className="mt-1 text-xs font-medium text-[var(--kzn-danger)]">{reportError}</p>
                )}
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
                    const file = e.target.files?.[0] ?? null;
                    if (file) {
                      const err = validatePhotoFile(file);
                      if (err) {
                        setPhotoFile(null);
                        setPhotoError(err);
                        return;
                      }
                    }
                    setPhotoFile(file);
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

      {/* Primary Action Bar — rendered only when there is an actionable CTA (no duplicate status banner) */}
      {((!participation) || (canOpenConfirmForm && !showSubmitForm)) && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--kzn-border)] bg-white/95 px-4 py-3 shadow-[var(--kzn-shadow-l)] backdrop-blur-sm lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
          <div className="mx-auto max-w-3xl">
            {!participation && !isDeadlinePassed && task.status === "approved" && (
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

            {!participation && (isDeadlinePassed || task.status === "completed") && (
              <div className="rounded-lg bg-[var(--kzn-secondary-bg)] py-3 text-center text-sm font-semibold text-[var(--kzn-muted)]">
                {task.status === "completed" ? "Задание завершено организатором" : "Приём отчётов завершён"}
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
          </div>
        </div>
      )}
      {effStatus === "needs_revision" && (
        <div ref={revisionNoticeRef} role="status" className="space-y-1.5 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <div className="text-sm font-bold text-amber-950">Отчёт возвращён на доработку</div>
          {latestSub?.reviewer_comment && <p className="text-xs text-amber-900">{latestSub.reviewer_comment}</p>}
        </div>
      )}
    </div>
  );
}

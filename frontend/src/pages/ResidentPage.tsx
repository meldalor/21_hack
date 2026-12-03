import { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Award,
  CheckCircle2,
  ClipboardList,
  Clock,
  Gift,
  Sparkles,
  Upload,
  AlertCircle,
  KeyRound,
  FileText,
  MapPin,
  Timer,
  Camera,
  Users,
  BookOpen,
  Info,
} from "lucide-react";
import { api } from "../api/client";
import type { Reward, Task, UserProfile } from "../types";
import {
  formatDuration,
  formatKazanDateTime,
  formatLocationSummary,
  formatScheduleSummary,
  formatVerificationMode,
} from "../utils/taskFormat";
import { AgentTraceBox } from "../components/AgentTraceBox";

interface Props {
  refreshTick: number;
  onDataChange: () => void;
}

const MODE_LABELS: Record<string, { text: string; tone: string }> = {
  manual: { text: "Проверка организатором + ИИ", tone: "bg-blue-50 text-blue-700 border-blue-200" },
  poll: { text: "Авто · мини-опрос", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  code: { text: "Авто · офлайн-код", tone: "bg-teal-50 text-teal-700 border-teal-200" },
  ai_assist: { text: "Авто · ИИ-агент", tone: "bg-teal-50 text-teal-700 border-teal-200" },
};

const SUB_STATUS_META: Record<string, { label: string; cls: string }> = {
  approved: { label: "Подтверждено", cls: "bg-emerald-100 text-emerald-800" },
  pending_organizer: { label: "На проверке организатора", cls: "bg-blue-100 text-blue-800" },
  needs_revision: { label: "Нужна доработка", cls: "bg-amber-100 text-amber-800" },
  escalated_moderator: { label: "Проверка модератором", cls: "bg-purple-100 text-purple-800" },
  rejected: { label: "Отклонено", cls: "bg-red-100 text-red-800" },
};

export function ResidentPage({ refreshTick, onDataChange }: Props) {
  const [tab, setTab] = useState<"tasks" | "reports" | "rewards">("tasks");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeTaskId, setActiveTaskId] = useState<number | null>(null);

  const [reportText, setReportText] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [pollAnswers, setPollAnswers] = useState<Record<string, string>>({});
  const [offlineCode, setOfflineCode] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [feedback, setFeedback] = useState<{ type: "ok" | "warn" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    const [t, r, p] = await Promise.all([
      api.getTasks("resident"),
      api.getRewards(),
      api.getProfile(1),
    ]);
    setTasks(t);
    setRewards(r);
    setProfile(p);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const openTaskForm = (task: Task) => {
    setActiveTaskId(activeTaskId === task.id ? null : task.id);
    setReportText("");
    setPhotoFile(null);
    setPhotoError(null);
    setPollAnswers({});
    setOfflineCode("");
    setFeedback(null);
  };

  const handleSubmit = async (task: Task) => {
    setFeedback(null);
    setPhotoError(null);

    if (task.requires_photo && (task.verification_mode === "manual" || task.verification_mode === "ai_assist") && !photoFile) {
      setPhotoError("Для этого задания обязательно приложить фотографию.");
      return;
    }

    setSubmitting(true);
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
              ? `Готово! Начислено +${res.points_awarded} б. Новый баланс: ${res.new_balance} б.`
              : sub.reviewer_comment || res.award_message || "Выполнение зафиксировано без повторного начисления.",
        });
      } else if (sub.status === "needs_revision" || sub.status === "rejected") {
        setFeedback({
          type: "err",
          text: sub.reviewer_comment || "Отчёт требует доработки.",
        });
      } else if (sub.status === "escalated_moderator") {
        setFeedback({
          type: "warn",
          text: sub.reviewer_comment || "Отчёт передан модератору на дополнительную проверку.",
        });
      } else {
        setFeedback({
          type: "ok",
          text: "Отчёт отправлен организатору на проверку. Статус можно отслеживать во вкладке «Отчёты».",
        });
      }

      setReportText("");
      setPhotoFile(null);
      setOfflineCode("");
      await load();
      onDataChange();
    } catch (e) {
      setFeedback({ type: "err", text: e instanceof Error ? e.message : "Ошибка отправки" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRedeem = async (reward: Reward) => {
    setFeedback(null);
    try {
      const res = await api.redeemReward(reward.id, 1);
      setFeedback({
        type: "ok",
        text: `Награда «${res.user_reward.title}» получена! Промокод: ${res.user_reward.promo_code}. Баланс: ${res.new_balance} б.`,
      });
      await load();
      onDataChange();
    } catch (e) {
      setFeedback({ type: "err", text: e instanceof Error ? e.message : "Не удалось обменять баллы" });
    }
  };

  const balance = profile?.user.points_balance ?? 0;
  const completedIds = new Set(profile?.completed_task_ids ?? []);

  return (
    <div className="mx-auto max-w-2xl pb-20 sm:pb-6">
      {/* Resident Balance Banner */}
      <section className="mb-5 rounded-2xl bg-gradient-to-r from-[var(--kzn-green)] to-[var(--kzn-teal)] p-5 text-white shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-emerald-100">
              Личный кабинет жителя · Моя Казань
            </div>
            <h1 className="mt-1 text-xl font-bold">{profile?.user.name ?? "Айрат Сафин"}</h1>
            <p className="mt-0.5 text-xs text-emerald-50">
              Участвуйте в городских заданиях и обменивайте баллы на награды
            </p>
          </div>
          <div className="rounded-2xl bg-white/15 px-4 py-3 text-right backdrop-blur-sm">
            <div className="text-xs text-emerald-100">Баланс</div>
            <div className="text-2xl font-bold leading-tight">{balance} б.</div>
          </div>
        </div>
      </section>

      {/* Tabs */}
      <div className="mb-4 grid grid-cols-3 gap-2 rounded-xl border border-[var(--kzn-border)] bg-white p-1.5">
        <button
          type="button"
          onClick={() => {
            setTab("tasks");
            setFeedback(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold sm:text-sm ${
            tab === "tasks" ? "bg-[var(--kzn-blue)] text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <ClipboardList className="h-4 w-4" />
          <span>Задания ({tasks.length})</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("reports");
            setFeedback(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold sm:text-sm ${
            tab === "reports" ? "bg-[var(--kzn-blue)] text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Отчёты ({profile?.submissions.length ?? 0})</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("rewards");
            setFeedback(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold sm:text-sm ${
            tab === "rewards" ? "bg-[var(--kzn-blue)] text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Gift className="h-4 w-4" />
          <span>Награды</span>
        </button>
      </div>

      {/* Feedback alert */}
      {feedback && (
        <div
          className={`mb-4 flex items-start gap-2 rounded-xl border p-3 text-sm ${
            feedback.type === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : feedback.type === "warn"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-red-200 bg-red-50 text-red-900"
          }`}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* TAB 1: Tasks catalog */}
      {tab === "tasks" && (
        <div className="space-y-4">
          {tasks.map((task) => {
            const mode = MODE_LABELS[task.verification_mode] ?? MODE_LABELS.manual;
            const isOpen = activeTaskId === task.id;
            const isCompleted = completedIds.has(task.id);
            const durationLabel = formatDuration(task.duration_minutes);

            return (
              <article key={task.id} className="kzn-card p-4 sm:p-5 space-y-3.5">
                {/* Header: Title, points, location/format, deadline, duration */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${mode.tone}`}>
                        {mode.text}
                      </span>
                      {isCompleted && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Баллы получены
                        </span>
                      )}
                    </div>
                    <h2 className="mt-2 text-base font-bold text-slate-900 sm:text-lg">{task.title}</h2>
                  </div>
                  <div className="shrink-0 rounded-xl bg-[var(--kzn-green-soft)] px-3 py-1.5 text-center">
                    <div className="text-base font-bold text-[var(--kzn-green)]">+{task.points}</div>
                    <div className="text-[10px] font-medium text-emerald-700">баллов</div>
                  </div>
                </div>

                {/* Key metadata: place/format, schedule, deadline, duration */}
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--kzn-blue)]" />
                    <span>{formatLocationSummary(task)}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--kzn-teal-dark)]" />
                    <span>
                      Отчёт до {formatKazanDateTime(task.report_deadline_at)} (Казань, UTC+3)
                    </span>
                  </span>
                  {task.schedule_mode === "fixed" && task.event_start_at && (
                    <span className="inline-flex items-center gap-1.5 text-slate-600">
                      <span>Проведение: {formatScheduleSummary(task)}</span>
                    </span>
                  )}
                  {durationLabel && (
                    <span className="inline-flex items-center gap-1 text-slate-600">
                      <Timer className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span>Длительность: {durationLabel}</span>
                    </span>
                  )}
                </div>

                {/* Section: О задании */}
                {task.description && (
                  <div className="text-sm">
                    <div className="text-xs font-bold uppercase tracking-wide text-slate-500">О задании</div>
                    <p className="mt-1 text-slate-700">{task.description}</p>
                  </div>
                )}

                {/* Section: Как выполнить */}
                {task.steps_instructions && (
                  <div className="text-sm">
                    <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Как выполнить</div>
                    <p className="mt-1 whitespace-pre-line text-slate-700">{task.steps_instructions}</p>
                  </div>
                )}

                {/* Section: Условия выполнения */}
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs text-slate-700 space-y-2">
                  <div className="font-bold uppercase tracking-wide text-slate-600">Условия выполнения</div>
                  {task.criteria.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-4">
                      {task.criteria.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>{task.conditions}</p>
                  )}

                  {/* Badges next to conditions: photo, one-time, max participants */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {task.requires_photo && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 font-semibold text-blue-800">
                        <Camera className="h-3 w-3" />
                        Фото обязательно
                        {task.photo_requirement_note ? `: ${task.photo_requirement_note}` : ""}
                      </span>
                    )}
                    {task.is_one_time && (
                      <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 font-semibold text-slate-700">
                        Выполнить можно один раз
                      </span>
                    )}
                    {task.max_participants && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 px-2.5 py-0.5 font-semibold text-slate-700">
                        <Users className="h-3 w-3" />
                        Лимит мест: {task.max_participants}
                      </span>
                    )}
                  </div>
                </div>

                {/* Section: Как подтвердить */}
                <div className="text-xs text-slate-600">
                  <span className="font-bold uppercase tracking-wide text-slate-500">Как подтвердить: </span>
                  <span className="text-slate-800">{formatVerificationMode(task.verification_mode)}</span>
                  <span className="text-slate-400"> · Организатор: {task.organizer_name}</span>
                </div>

                {/* Optional: Обучение перед выполнением (shown ONLY when filled) */}
                {task.training_material && (
                  <div className="flex items-start gap-2 rounded-xl border border-teal-200 bg-teal-50/50 p-3 text-xs text-teal-950">
                    <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-teal-dark)]" />
                    <div>
                      <div className="font-semibold">Обучение перед выполнением</div>
                      <p className="mt-0.5 whitespace-pre-line">{task.training_material}</p>
                    </div>
                  </div>
                )}

                {/* Optional: Примечание для участников (shown ONLY when filled) */}
                {task.participant_note && (
                  <div className="flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50/50 p-3 text-xs text-slate-700">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />
                    <div>
                      <div className="font-semibold text-slate-800">Примечание для участников</div>
                      <p className="mt-0.5">{task.participant_note}</p>
                    </div>
                  </div>
                )}

                {/* Action button */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => openTaskForm(task)}
                    className={isOpen ? "kzn-btn-secondary w-full py-2.5 text-sm" : "kzn-btn-primary w-full py-2.5 text-sm"}
                  >
                    {isOpen
                      ? "Скрыть форму"
                      : isCompleted
                      ? "Отправить повторно (проверка защиты от дублей)"
                      : task.verification_mode === "poll"
                      ? "Пройти мини-опрос"
                      : task.verification_mode === "code"
                      ? "Ввести одноразовый код"
                      : "Отправить отчёт о выполнении"}
                  </button>
                </div>

                {isOpen && (
                  <div className="space-y-3 border-t border-slate-200 pt-4">
                    {task.verification_mode === "poll" && (
                      <div className="space-y-3">
                        {task.poll_questions.map((q, idx) => (
                          <div key={q.id} className="rounded-xl border border-slate-200 p-3">
                            <div className="text-sm font-semibold text-slate-800">
                              {idx + 1}. {q.question}
                            </div>
                            <div className="mt-2 space-y-1.5">
                              {q.options.map((opt) => (
                                <label
                                  key={opt}
                                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50"
                                >
                                  <input
                                    type="radio"
                                    name={`poll-${task.id}-${q.id}`}
                                    checked={pollAnswers[q.id] === opt}
                                    onChange={() => setPollAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                                    className="accent-[var(--kzn-green)]"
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
                        <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                          <KeyRound className="h-3.5 w-3.5" />
                          Одноразовый код от координатора (демо: KZN-RUN-101)
                        </label>
                        <input
                          type="text"
                          value={offlineCode}
                          onChange={(e) => setOfflineCode(e.target.value)}
                          placeholder="Например: KZN-RUN-101"
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase focus:border-[var(--kzn-blue)] focus:outline-none"
                        />
                      </div>
                    )}

                    {(task.verification_mode === "manual" || task.verification_mode === "ai_assist") && (
                      <>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">
                            Описание выполненного задания
                          </label>
                          <textarea
                            rows={3}
                            value={reportText}
                            onChange={(e) => setReportText(e.target.value)}
                            placeholder="Опишите, что сделали и где (от 20 символов; короткий текст типа «был» автопроверка вернёт на доработку)"
                            className="w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-[var(--kzn-blue)] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                            <Upload className="h-3.5 w-3.5" />
                            Фотография подтверждения{" "}
                            {task.requires_photo ? "(обязательно)" : "(опционально · проверяется на дубли SHA-256)"}
                          </label>
                          {task.requires_photo && task.photo_requirement_note && (
                            <p className="mb-1 text-xs text-slate-500">{task.photo_requirement_note}</p>
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                              setPhotoFile(e.target.files?.[0] ?? null);
                              setPhotoError(null);
                            }}
                            className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
                          />
                          {photoError && <p className="mt-1 text-xs font-medium text-red-600">{photoError}</p>}
                        </div>
                      </>
                    )}

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleSubmit(task)}
                      className="kzn-btn-primary flex w-full items-center justify-center gap-2 py-2.5 text-sm"
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>{submitting ? "Проверяем..." : "Отправить на проверку"}</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* TAB 2: My reports */}
      {tab === "reports" && (
        <div className="space-y-3">
          {(!profile || profile.submissions.length === 0) && (
            <div className="kzn-card p-8 text-center text-sm text-slate-500">
              Вы ещё не отправляли отчёты. Выберите задание во вкладке «Задания».
            </div>
          )}
          {profile?.submissions.map((sub) => {
            const st = SUB_STATUS_META[sub.status] ?? { label: sub.status, cls: "bg-slate-100 text-slate-700" };
            return (
              <div key={sub.id} className="kzn-card space-y-2.5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900">
                    #{sub.id} · {sub.task_title}
                  </div>
                  <div className="flex items-center gap-2">
                    {sub.auto_processed && (
                      <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
                        Автообработка
                      </span>
                    )}
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.cls}`}>
                      {st.label}
                    </span>
                  </div>
                </div>

                {sub.report_text && <p className="text-sm text-slate-700">{sub.report_text}</p>}
                {sub.submitted_code && (
                  <div className="font-mono text-xs text-slate-600">Введённый код: {sub.submitted_code}</div>
                )}
                {sub.photo_url && (
                  <img
                    src={sub.photo_url}
                    alt="Фото отчёта"
                    className="max-h-44 rounded-xl border border-slate-200 object-cover"
                  />
                )}
                {sub.reviewer_comment && (
                  <div className="rounded-xl bg-slate-50 p-2.5 text-xs text-slate-700">
                    <span className="font-semibold">Комментарий: </span>
                    {sub.reviewer_comment}
                  </div>
                )}

                <AgentTraceBox
                  title="Журнал автопроверки"
                  summary={sub.ai_summary}
                  verdict={sub.ai_verdict}
                  confidence={sub.ai_confidence}
                  trace={sub.ai_trace}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: Rewards & QR certificates */}
      {tab === "rewards" && (
        <div className="space-y-6">
          <div className="space-y-3">
            <h2 className="text-base font-bold text-slate-900">Витрина наград</h2>
            {rewards.map((reward) => {
              const outOfStock = reward.stock <= 0;
              const notEnough = balance < reward.cost_points;
              return (
                <div key={reward.id} className="kzn-card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-[var(--kzn-blue)]">{reward.partner_name}</div>
                      <h3 className="mt-0.5 text-base font-bold text-slate-900">{reward.title}</h3>
                      <p className="mt-1 text-xs text-slate-600">{reward.description}</p>
                      <div className="mt-2 text-xs text-slate-500">
                        Остаток:{" "}
                        <span className={outOfStock ? "font-bold text-red-600" : "font-semibold"}>
                          {reward.stock} шт.
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-lg font-bold text-[var(--kzn-navy)]">{reward.cost_points} б.</div>
                      <button
                        type="button"
                        onClick={() => handleRedeem(reward)}
                        className={`mt-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                          outOfStock || notEnough
                            ? "border border-slate-300 bg-slate-100 text-slate-600 hover:bg-slate-200"
                            : "kzn-btn-primary"
                        }`}
                      >
                        {outOfStock
                          ? "Нет в наличии"
                          : notEnough
                          ? `Не хватает ${reward.cost_points - balance} б.`
                          : "Обменять"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-3">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Award className="h-5 w-5 text-[var(--kzn-green)]" />
              Мои награды и QR-сертификаты ({profile?.rewards.length ?? 0})
            </h2>
            {(!profile || profile.rewards.length === 0) && (
              <div className="kzn-card p-6 text-center text-sm text-slate-500">
                Пока нет полученных наград. Выполните задания и обменяйте баллы выше.
              </div>
            )}
            {profile?.rewards.map((ur) => (
              <div key={ur.id} className="kzn-card flex flex-col items-center justify-between gap-4 p-4 sm:flex-row">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-[var(--kzn-teal-dark)]">{ur.partner_name}</div>
                  <div className="text-base font-bold text-slate-900">{ur.title}</div>
                  <div className="inline-block rounded-lg bg-slate-100 px-3 py-1 font-mono text-sm font-bold tracking-wider text-slate-900">
                    {ur.promo_code}
                  </div>
                  <div className="text-xs text-slate-500">Покажите промокод или QR-код партнёру</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                  <QRCodeSVG value={ur.qr_payload} size={108} />
                </div>
              </div>
            ))}
          </div>

          {profile && profile.transactions.length > 0 && (
            <div className="kzn-card p-4">
              <h3 className="mb-3 text-sm font-bold text-slate-900">История баллов</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {profile.transactions.map((tx) => (
                  <li key={tx.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="text-slate-700">{tx.reason}</span>
                    <span
                      className={`shrink-0 font-bold ${
                        tx.delta > 0 ? "text-[var(--kzn-green)]" : "text-red-600"
                      }`}
                    >
                      {tx.delta > 0 ? `+${tx.delta}` : tx.delta} б.
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import { ShieldAlert, Sparkles, Check, X, RotateCcw, MapPin, Clock, Download } from "lucide-react";
import { api } from "../api/client";
import type { Submission, Task } from "../types";
import {
  formatDuration,
  formatKazanDateTime,
  formatLocationSummary,
  formatPointsLabel,
  formatScheduleSummary,
  formatVerificationMode,
} from "../utils/taskFormat";
import { AgentTraceBox } from "../components/AgentTraceBox";
import { QueueFolder } from "../components/QueueFolder";
import { AutoApprovalSwitch } from "../components/AutoApprovalSwitch";

interface Props {
  refreshTick: number;
  onDataChange: () => void;
}

export function ModeratorPage({ refreshTick, onDataChange }: Props) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [taskComments, setTaskComments] = useState<Record<number, string>>({});
  const [taskErrors, setTaskErrors] = useState<Record<number, string>>({});
  const [subComments, setSubComments] = useState<Record<number, string>>({});
  const [subErrors, setSubErrors] = useState<Record<number, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [t, s] = await Promise.all([
      api.getTasks("moderator"),
      api.getSubmissions(),
    ]);
    setTasks(t);
    setSubmissions(s);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const handleModerateTask = async (task: Task, decision: "approved" | "rejected") => {
    setNotice(null);
    const comment = (taskComments[task.id] ?? "").trim();
    if (decision === "rejected" && !comment) {
      setTaskErrors((prev) => ({ ...prev, [task.id]: "Укажите причину возврата заявки организатору." }));
      return;
    }
    setTaskErrors((prev) => {
      const copy = { ...prev };
      delete copy[task.id];
      return copy;
    });
    try {
      await api.moderateTask(task.id, decision, comment);
      setNotice(
        decision === "approved"
          ? `Задание «${task.title}» согласовано и теперь видно жителям.`
          : `Задание «${task.title}» возвращено организатору с замечанием.`
      );
      await load();
      onDataChange();
    } catch (err) {
      setTaskErrors((prev) => ({
        ...prev,
        [task.id]: err instanceof Error ? err.message : "Ошибка модерации",
      }));
    }
  };

  const handleResolveEscalation = async (subId: number, decision: "approved" | "needs_revision" | "rejected") => {
    setNotice(null);
    const comment = (subComments[subId] ?? "").trim();
    if (decision !== "approved" && !comment) {
      setSubErrors((prev) => ({ ...prev, [subId]: "Укажите причину решения по спорному отчёту." }));
      return;
    }
    setSubErrors((prev) => {
      const copy = { ...prev };
      delete copy[subId];
      return copy;
    });
    try {
      const res = await api.reviewSubmission(subId, decision, comment);
      setNotice(
        decision === "approved"
          ? `Спорный отчёт #${subId} одобрен модератором. ${res.award_message}`
          : decision === "needs_revision"
          ? `Спорный отчёт #${subId} возвращён жителю на доработку.`
          : `Спорный отчёт #${subId} отклонён модератором.`
      );
      await load();
      onDataChange();
    } catch (err) {
      setSubErrors((prev) => ({
        ...prev,
        [subId]: err instanceof Error ? err.message : "Ошибка обработки эскалации",
      }));
    }
  };

  const pendingTasks = tasks.filter((t) => t.status === "pending_moderation");
  const tasksByOrganizer = new Map<number, { name: string; tasks: Task[] }>();
  for (const task of pendingTasks) {
    const group = tasksByOrganizer.get(task.organizer_id);
    if (group) {
      group.tasks.push(task);
    } else {
      tasksByOrganizer.set(task.organizer_id, {
        name: task.organizer_name || "Организация не указана",
        tasks: [task],
      });
    }
  }
  const escalatedSubs = submissions.filter((s) => s.status === "escalated_moderator");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--kzn-navy)]">
            Панель модератора
          </h1>
          <p className="text-sm text-slate-600">
            Контроль качества заявок на задания и разбор спорных случаев от организаторов
          </p>
        </div>
        <a
          href="/api/stats/export.csv"
          download="gorod-spasibo-report.csv"
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--kzn-border)] bg-white px-3.5 py-2 text-xs font-semibold text-[var(--kzn-navy)] transition hover:bg-slate-50"
        >
          <Download className="h-3.5 w-3.5 text-[var(--kzn-blue)]" />
          Экспорт статистики (CSV)
        </a>
      </div>

      <AutoApprovalSwitch refreshTick={refreshTick} />

      {notice && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
          {notice}
        </div>
      )}

      {/* Queue 1: Pending Tasks */}
      <section className="kzn-card p-5">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Sparkles className="h-5 w-5 text-[var(--kzn-blue)]" />
          Очередь новых заявок на публикацию ({pendingTasks.length})
        </h2>

        {pendingTasks.length === 0 ? (
          <div className="mt-4 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
            Очередь заявок пуста — все задания обработаны.
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {Array.from(tasksByOrganizer, ([organizerId, group]) => (
              <QueueFolder key={organizerId} title={group.name}>
                {group.tasks.map((task) => (
                  <article key={task.id} className="space-y-4 rounded-lg border border-[var(--kzn-border)] bg-white p-4 sm:p-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
                      <h3 className="min-w-0 flex-1 text-xl leading-snug font-bold wrap-break-word text-[var(--kzn-navy)] sm:text-2xl">
                        {task.title}
                      </h3>
                      <span className="shrink-0 rounded-lg bg-[var(--kzn-green-soft)] px-2.5 py-1 text-sm font-semibold text-[var(--kzn-green)]">
                        +{formatPointsLabel(task.points)}
                      </span>
                    </div>

                    {task.description && <p className="text-sm text-slate-600">{task.description}</p>}

                    <dl className="grid gap-3 rounded-lg bg-[var(--kzn-bg)] p-3 text-sm text-slate-700 sm:grid-cols-2 sm:gap-x-5">
                      <div className="min-w-0 pl-6">
                        <dt className="relative font-semibold text-[var(--kzn-navy)]">
                          <MapPin aria-hidden="true" className="absolute top-0.5 -left-6 h-4 w-4 text-[var(--kzn-blue)]" />
                          Место
                        </dt>
                        <dd className="wrap-break-word">{formatLocationSummary(task)}</dd>
                        {task.address_verified_source === "demo_directory" && (
                          <dd className="text-xs text-slate-600">Адрес из демосправочника</dd>
                        )}
                      </div>
                      <div className="min-w-0 pl-6">
                        <dt className="relative font-semibold text-[var(--kzn-navy)]">
                          <Clock aria-hidden="true" className="absolute top-0.5 -left-6 h-4 w-4 text-[var(--kzn-teal-dark)]" />
                          Сроки
                        </dt>
                        <dd>{formatScheduleSummary(task)}</dd>
                        <dd>Отчёт до {formatKazanDateTime(task.report_deadline_at)}</dd>
                        {task.duration_minutes ? <dd>Длительность {formatDuration(task.duration_minutes)}</dd> : null}
                      </div>
                    </dl>

                    {task.steps_instructions && (
                      <div className="space-y-1 text-sm text-slate-700">
                        <h4 className="font-semibold text-[var(--kzn-navy)]">Инструкция</h4>
                        <p className="whitespace-pre-line">{task.steps_instructions}</p>
                      </div>
                    )}

                    <div className="space-y-1 text-sm text-slate-700">
                      <h4 className="font-semibold text-[var(--kzn-navy)]">Условия и критерии проверки</h4>
                      <p>{formatVerificationMode(task.verification_mode)}{task.requires_photo ? ". Фото обязательно." : ""}</p>
                      {task.criteria.length > 0 ? (
                        <ul className="list-disc pl-4 space-y-0.5">
                          {task.criteria.map((c, idx) => (
                            <li key={idx}>{c}</li>
                          ))}
                        </ul>
                      ) : task.conditions && (
                        <p className="whitespace-pre-line">{task.conditions}</p>
                      )}
                    </div>

                    {task.ai_precheck && (
                      <AgentTraceBox
                        title="ИИ-премодерация заявки"
                        summary={task.ai_precheck.summary}
                        verdict={`${task.ai_precheck.verdict} · риск ${task.ai_precheck.risk_level}`}
                        confidence={task.ai_precheck.confidence}
                        trace={task.ai_precheck.trace}
                      />
                    )}

                    <div className="space-y-1">
                      <input
                        type="text"
                        value={taskComments[task.id] ?? ""}
                        onChange={(e) => {
                          setTaskComments((prev) => ({ ...prev, [task.id]: e.target.value }));
                          setTaskErrors((prev) => {
                            const copy = { ...prev };
                            delete copy[task.id];
                            return copy;
                          });
                        }}
                        placeholder="Комментарий организатору (обязателен при возврате)"
                        className={`w-full rounded-xl border px-3 py-2 text-xs focus:outline-none ${
                          taskErrors[task.id] ? "border-red-400" : "border-slate-300 focus:border-[var(--kzn-blue)]"
                        }`}
                      />
                      {taskErrors[task.id] && (
                        <p className="text-xs font-medium text-red-600">{taskErrors[task.id]}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleModerateTask(task, "approved")}
                        className="kzn-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
                      >
                        <Check className="h-4 w-4" />
                        Согласовать и опубликовать
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModerateTask(task, "rejected")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-red-100 px-4 py-2 text-xs font-semibold text-red-800 hover:bg-red-200"
                      >
                        <X className="h-4 w-4" />
                        Вернуть с причиной
                      </button>
                    </div>
                  </article>
                ))}
              </QueueFolder>
            ))}
          </div>
        )}
      </section>

      {/* Queue 2: Escalated Suspicious Submissions */}
      <section className="kzn-card p-5">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <ShieldAlert className="h-5 w-5 text-red-600" />
          Спорные отчёты, переданные организаторами ({escalatedSubs.length})
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Обычные отчёты жителей проверяют организаторы заданий (и автоматика). Сюда попадают только спорные случаи,
          явно переданные организатором модератору.
        </p>

        {escalatedSubs.length === 0 ? (
          <div className="mt-4 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
            Спорных обращений от организаторов сейчас нет.
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {escalatedSubs.map((sub) => (
              <div key={sub.id} className="rounded-xl border border-red-200 bg-red-50/30 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-900">
                    Отчёт #{sub.id} · {sub.task_title} ({sub.resident_name})
                  </div>
                  {sub.duplicate_flag && (
                    <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-700">
                      Обнаружен дубль
                    </span>
                  )}
                </div>

                <p className="rounded-lg bg-white p-3 text-sm text-slate-800 border border-slate-200">
                  {sub.report_text}
                </p>

                {sub.photo_url && (
                  <img
                    src={sub.photo_url}
                    alt="Спорное фото"
                    className="max-h-44 rounded-xl border border-slate-200 object-cover"
                  />
                )}

                {sub.reviewer_comment && (
                  <div className="rounded-lg border border-purple-200 bg-purple-50 px-3 py-2 text-xs text-purple-900">
                    {sub.reviewer_comment}
                  </div>
                )}

                <AgentTraceBox
                  title="Анализ ИИ-агента"
                  summary={sub.ai_summary}
                  verdict={sub.ai_verdict}
                  confidence={sub.ai_confidence}
                  trace={sub.ai_trace}
                  defaultOpen
                />

                <div className="space-y-1">
                  <input
                    type="text"
                    value={subComments[sub.id] ?? ""}
                    onChange={(e) => {
                      setSubComments((prev) => ({ ...prev, [sub.id]: e.target.value }));
                      setSubErrors((prev) => {
                        const copy = { ...prev };
                        delete copy[sub.id];
                        return copy;
                      });
                    }}
                    placeholder="Причина решения модератора (обязательна при отклонении или доработке)"
                    className={`w-full rounded-xl border bg-white px-3 py-2 text-xs focus:outline-none ${
                      subErrors[sub.id] ? "border-red-400" : "border-slate-300 focus:border-[var(--kzn-blue)]"
                    }`}
                  />
                  {subErrors[sub.id] && (
                    <p className="text-xs font-medium text-red-600">{subErrors[sub.id]}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleResolveEscalation(sub.id, "rejected")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    <X className="h-4 w-4" />
                    Отклонить (дубль/нарушение)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolveEscalation(sub.id, "needs_revision")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-100 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    На доработку
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolveEscalation(sub.id, "approved")}
                    className="kzn-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                  >
                    <Check className="h-4 w-4" />
                    Принять вручную
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

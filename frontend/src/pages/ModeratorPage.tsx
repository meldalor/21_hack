import { useCallback, useEffect, useState } from "react";
import { ShieldAlert, Sparkles, Check, X, RotateCcw, Bot, MapPin, Clock } from "lucide-react";
import { api } from "../api/client";
import type { ModerationStats, Submission, Task } from "../types";
import {
  formatDuration,
  formatKazanDateTime,
  formatLocationSummary,
  formatScheduleSummary,
} from "../utils/taskFormat";
import { AgentTraceBox } from "../components/AgentTraceBox";

interface Props {
  refreshTick: number;
  onDataChange: () => void;
}

export function ModeratorPage({ refreshTick, onDataChange }: Props) {
  const [stats, setStats] = useState<ModerationStats | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [taskComments, setTaskComments] = useState<Record<number, string>>({});
  const [taskErrors, setTaskErrors] = useState<Record<number, string>>({});
  const [subComments, setSubComments] = useState<Record<number, string>>({});
  const [subErrors, setSubErrors] = useState<Record<number, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [st, t, s] = await Promise.all([
      api.getStats(),
      api.getTasks("moderator"),
      api.getSubmissions(),
    ]);
    setStats(st);
    setTasks(t);
    setSubmissions(s);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const handleToggleAutoApprove = async () => {
    if (!stats) return;
    const next = !stats.auto_approve_safe_tasks;
    await api.setAutoApprove(next);
    setNotice(
      next
        ? "Включено автосогласование типовых заявок (низкий риск и уверенность агента ≥ 85%)."
        : "Автосогласование отключено: все новые заявки попадают в ручную очередь."
    );
    await load();
    onDataChange();
  };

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
  const escalatedSubs = submissions.filter((s) => s.status === "escalated_moderator");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--kzn-navy)]">
            Панель модератора · Центр автоматизации
          </h1>
          <p className="text-sm text-slate-600">
            Контроль качества заявок, разбор только спорных случаев и метрики снижения ручной нагрузки
          </p>
        </div>

        {stats && (
          <button
            type="button"
            onClick={handleToggleAutoApprove}
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              stats.auto_approve_safe_tasks
                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Bot className="h-4 w-4" />
            <span>
              Авто-допуск типовых заявок: {stats.auto_approve_safe_tasks ? "ВКЛ" : "ВЫКЛ"}
            </span>
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
          {notice}
        </div>
      )}

      {/* Moderation KPI Cards */}
      {stats && (
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="kzn-card p-4">
            <div className="text-xs font-medium text-slate-500">Автообработка отчётов</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-[var(--kzn-green)]">
                {stats.automation_rate_percent}%
              </span>
              <span className="text-xs text-slate-500">
                ({stats.auto_processed_submissions} из {stats.total_submissions})
              </span>
            </div>
          </div>

          <div className="kzn-card p-4">
            <div className="text-xs font-medium text-slate-500">Новые заявки на задания</div>
            <div className="mt-1 text-2xl font-bold text-[var(--kzn-blue)]">{stats.pending_tasks}</div>
            <div className="text-xs text-slate-500">автосогласовано: {stats.auto_moderated_tasks}</div>
          </div>

          <div className="kzn-card p-4">
            <div className="text-xs font-medium text-slate-500">Спорные эскалации</div>
            <div className="mt-1 text-2xl font-bold text-amber-600">{stats.escalated_submissions}</div>
            <div className="text-xs text-slate-500">переданы организаторами</div>
          </div>

          <div className="kzn-card p-4">
            <div className="text-xs font-medium text-slate-500">Поймано дублей / фрода</div>
            <div className="mt-1 text-2xl font-bold text-red-600">{stats.duplicates_caught}</div>
            <div className="text-xs text-slate-500">SHA-256 фото, текст, коды</div>
          </div>
        </section>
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
          <div className="mt-4 space-y-4">
            {pendingTasks.map((task) => (
              <div key={task.id} className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                        Новая заявка
                      </span>
                      <span className="text-xs text-slate-500">{task.organizer_name}</span>
                    </div>
                    <h3 className="mt-1.5 text-base font-bold text-slate-900">{task.title}</h3>
                  </div>
                  <div className="rounded-xl bg-[var(--kzn-green-soft)] px-3 py-1 text-sm font-bold text-[var(--kzn-green)]">
                    +{task.points} б.
                  </div>
                </div>

                {task.description && <p className="text-sm text-slate-600">{task.description}</p>}

                <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-[var(--kzn-blue)]" />
                    {formatLocationSummary(task)}
                    {task.address_verified_source === "demo_directory" && (
                      <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                        демосправочник
                      </span>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-[var(--kzn-teal-dark)]" />
                    {formatScheduleSummary(task)} · отчёт до {formatKazanDateTime(task.report_deadline_at)}
                    {formatDuration(task.duration_minutes) ? ` (${formatDuration(task.duration_minutes)})` : ""}
                  </span>
                </div>

                <div className="rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700 space-y-1">
                  <div className="font-semibold">
                    Условия и критерии проверки ({task.verification_mode}
                    {task.requires_photo ? ", фото обязательно" : ""}):
                  </div>
                  {task.criteria.length > 0 ? (
                    <ul className="list-disc pl-4 space-y-0.5">
                      {task.criteria.map((c, idx) => (
                        <li key={idx}>{c}</li>
                      ))}
                    </ul>
                  ) : (
                    <div>{task.conditions}</div>
                  )}
                </div>

                {task.ai_precheck && (
                  <AgentTraceBox
                    title="ИИ-премодерация заявки"
                    summary={task.ai_precheck.summary}
                    verdict={`${task.ai_precheck.verdict} · риск ${task.ai_precheck.risk_level}`}
                    confidence={task.ai_precheck.confidence}
                    trace={task.ai_precheck.trace}
                    defaultOpen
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
              </div>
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

import { useCallback, useEffect, useState } from "react";
import { PlusCircle, Check, RotateCcw, X, Edit3 } from "lucide-react";
import { api } from "../api/client";
import type { Submission, Task } from "../types";
import { AgentTraceBox } from "../components/AgentTraceBox";

interface Props {
  refreshTick: number;
  onDataChange: () => void;
}

const TASK_STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  pending_moderation: { text: "На модерации", cls: "bg-amber-100 text-amber-800" },
  approved: { text: "Опубликовано", cls: "bg-emerald-100 text-emerald-800" },
  rejected: { text: "Возвращено с замечанием", cls: "bg-red-100 text-red-800" },
};

export function OrganizerPage({ refreshTick, onDataChange }: Props) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [editingTaskId, setEditingTaskId] = useState<number | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("subbotnik");
  const [conditions, setConditions] = useState("");
  const [points, setPoints] = useState(20);
  const [deadline, setDeadline] = useState("2026-12-28");
  const [verificationMode, setVerificationMode] = useState<"manual" | "ai_assist" | "poll" | "code">("manual");
  const [isOneTime, setIsOneTime] = useState(true);
  const [requiresPhoto, setRequiresPhoto] = useState(false);
  const [codesInput, setCodesInput] = useState("KZN-EVENT-201, KZN-EVENT-202");

  const [reviewComments, setReviewComments] = useState<Record<number, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [t, s] = await Promise.all([api.getTasks("organizer"), api.getSubmissions()]);
    setTasks(t);
    setSubmissions(s);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const resetForm = () => {
    setEditingTaskId(null);
    setTitle("");
    setDescription("");
    setCategory("subbotnik");
    setConditions("");
    setPoints(20);
    setDeadline("2026-12-28");
    setVerificationMode("manual");
    setIsOneTime(true);
    setRequiresPhoto(false);
  };

  const startEditRejected = (task: Task) => {
    setEditingTaskId(task.id);
    setTitle(task.title);
    setDescription(task.description);
    setCategory(task.category);
    setConditions(task.conditions);
    setPoints(task.points);
    setDeadline(task.deadline);
    setVerificationMode(task.verification_mode);
    setIsOneTime(task.is_one_time);
    setRequiresPhoto(task.requires_photo);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      if (editingTaskId) {
        await api.updateTask(editingTaskId, {
          organizer_id: 2,
          title,
          description,
          category,
          conditions,
          points,
          deadline,
          is_one_time: isOneTime,
          requires_photo: requiresPhoto,
          verification_mode: verificationMode,
        });
        setNotice("Задание исправлено и повторно отправлено в очередь модератора.");
      } else {
        const created = await api.createTask({
          organizer_id: 2,
          title,
          description,
          category,
          conditions,
          points,
          deadline,
          is_one_time: isOneTime,
          requires_photo: requiresPhoto,
          verification_mode: verificationMode,
          poll_questions:
            verificationMode === "poll"
              ? [
                  {
                    id: "q1",
                    question: "Оцените актуальность инициативы",
                    options: ["Очень актуально", "Полезно", "Требует доработки"],
                  },
                ]
              : undefined,
          offline_codes:
            verificationMode === "code"
              ? codesInput
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean)
              : undefined,
        });
        setNotice(
          created.status === "approved"
            ? `Задание «${created.title}» автоматически согласовано по правилам и опубликовано.`
            : `Заявка «${created.title}» отправлена модератору с результатом ИИ-премодерации.`
        );
      }
      resetForm();
      await load();
      onDataChange();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Ошибка сохранения задания");
    } finally {
      setSaving(false);
    }
  };

  const handleReview = async (subId: number, decision: "approved" | "needs_revision" | "rejected") => {
    setNotice(null);
    try {
      const comment = reviewComments[subId] ?? "";
      const res = await api.reviewSubmission(subId, decision, comment);
      setNotice(
        decision === "approved"
          ? res.points_awarded > 0
            ? `Отчёт #${subId} подтверждён! Жителю начислено +${res.points_awarded} б.`
            : `Отчёт #${subId} подтверждён. ${res.award_message}`
          : `Отчёт #${subId} обновлён (${decision}).`
      );
      await load();
      onDataChange();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Ошибка проверки отчёта");
    }
  };

  const pendingReports = submissions.filter((s) => s.status === "pending_organizer");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-[var(--kzn-navy)]">Кабинет организатора</h1>
          <p className="text-sm text-slate-600">
            Создавайте городские задания и проверяйте только те отчёты, которые требуют участия сотрудника
          </p>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Create / Edit Task Form */}
        <section className="kzn-card p-5 lg:col-span-5">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <PlusCircle className="h-5 w-5 text-[var(--kzn-green)]" />
            {editingTaskId ? `Доработка заявки #${editingTaskId}` : "Новое городское задание"}
          </h2>

          <form onSubmit={handleSaveTask} className="mt-4 space-y-3 text-sm">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Название задания</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Например: Субботник в сквере им. Тинчурина"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 focus:border-[var(--kzn-blue)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Описание</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Место сбора, время, цель мероприятия"
                className="w-full rounded-xl border border-slate-300 p-2.5 focus:border-[var(--kzn-blue)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Условия подтверждения</label>
              <textarea
                required
                rows={2}
                value={conditions}
                onChange={(e) => setConditions(e.target.value)}
                placeholder="Что житель должен отправить для начисления баллов"
                className="w-full rounded-xl border border-slate-300 p-2.5 focus:border-[var(--kzn-blue)] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Баллы</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={points}
                  onChange={(e) => setPoints(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Срок (до)</label>
                <input
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Способ подтверждения</label>
              <select
                value={verificationMode}
                onChange={(e) => setVerificationMode(e.target.value as typeof verificationMode)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
              >
                <option value="manual">Ручная проверка организатором (+ подсказка ИИ)</option>
                <option value="ai_assist">ИИ-агент (автоподтверждение + эскалация спорных)</option>
                <option value="poll">Встроенный мини-опрос (автоматически)</option>
                <option value="code">Одноразовый офлайн-код (автоматически)</option>
              </select>
            </div>

            {verificationMode === "code" && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Одноразовые коды (через запятую)
                </label>
                <input
                  value={codesInput}
                  onChange={(e) => setCodesInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              </div>
            )}

            <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={isOneTime}
                  onChange={(e) => setIsOneTime(e.target.checked)}
                  className="accent-[var(--kzn-green)]"
                />
                Одноразовое (без двойного начисления)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={requiresPhoto}
                  onChange={(e) => setRequiresPhoto(e.target.checked)}
                  className="accent-[var(--kzn-green)]"
                />
                Требовать фото
              </label>
            </div>

            <div className="flex gap-2 pt-2">
              <button type="submit" disabled={saving} className="kzn-btn-primary flex-1 py-2.5 text-sm">
                {saving
                  ? "Отправка..."
                  : editingTaskId
                  ? "Отправить исправленное на модерацию"
                  : "Отправить заявку на модерацию"}
              </button>
              {editingTaskId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600"
                >
                  Отмена
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Reports Queue for Organizer */}
        <section className="space-y-4 lg:col-span-7">
          <div className="kzn-card p-5">
            <h2 className="text-base font-bold text-slate-900">
              Очередь отчётов на проверку ({pendingReports.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Неполные отчёты, опросы, коды и дубли уже отфильтрованы системой автоматически.
            </p>

            {pendingReports.length === 0 ? (
              <div className="mt-4 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
                Нет отчётов, ожидающих ручной проверки.
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {pendingReports.map((sub) => (
                  <div key={sub.id} className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">
                          Отчёт #{sub.id} · {sub.task_title}
                        </div>
                        <div className="text-xs text-slate-500">
                          Участник: {sub.resident_name} · Награда: +{sub.task_points} б.
                        </div>
                      </div>
                    </div>

                    <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-800">{sub.report_text}</p>

                    {sub.photo_url && (
                      <img
                        src={sub.photo_url}
                        alt="Фото участника"
                        className="max-h-48 rounded-xl border border-slate-200 object-cover"
                      />
                    )}

                    <AgentTraceBox
                      title="Рекомендация ИИ-агента организатору"
                      summary={sub.ai_summary}
                      verdict={sub.ai_verdict}
                      confidence={sub.ai_confidence}
                      trace={sub.ai_trace}
                    />

                    <input
                      type="text"
                      value={reviewComments[sub.id] ?? ""}
                      onChange={(e) => setReviewComments((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                      placeholder="Комментарий участнику (обязателен при возврате или отклонении)"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => handleReview(sub.id, "approved")}
                        className="kzn-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                      >
                        <Check className="h-4 w-4" />
                        Подтвердить (+{sub.task_points} б.)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReview(sub.id, "needs_revision")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-100 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-200"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        На доработку
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReview(sub.id, "rejected")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-red-100 px-3.5 py-2 text-xs font-semibold text-red-800 hover:bg-red-200"
                      >
                        <X className="h-4 w-4" />
                        Отклонить
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Organizer's tasks list */}
          <div className="kzn-card p-5">
            <h2 className="text-base font-bold text-slate-900">Мои задания ({tasks.length})</h2>
            <div className="mt-3 space-y-2.5">
              {tasks.map((task) => {
                const st = TASK_STATUS_LABEL[task.status] ?? { text: task.status, cls: "bg-slate-100 text-slate-700" };
                return (
                  <div key={task.id} className="rounded-xl border border-slate-200 p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        #{task.id} {task.title} (+{task.points} б.)
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.cls}`}>
                        {st.text}
                      </span>
                    </div>
                    {task.moderation_comment && (
                      <div className="mt-1.5 text-xs text-slate-600">
                        Модератор: {task.moderation_comment}
                      </div>
                    )}
                    {task.offline_codes.length > 0 && (
                      <div className="mt-1.5 text-xs text-slate-500">
                        Коды: {task.offline_codes.map((c) => `${c.code}${c.used_by ? " (погашен)" : ""}`).join(", ")}
                      </div>
                    )}
                    {task.status === "rejected" && (
                      <button
                        type="button"
                        onClick={() => startEditRejected(task)}
                        className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--kzn-blue)] hover:underline"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Исправить и отправить снова
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

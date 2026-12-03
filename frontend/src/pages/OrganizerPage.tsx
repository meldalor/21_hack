import { useCallback, useEffect, useState } from "react";
import { ClipboardList, PlusCircle, Inbox } from "lucide-react";
import { api } from "../api/client";
import type { Submission, Task, User } from "../types";
import { MyTasksTab } from "../components/organizer/MyTasksTab";
import { OrganizerTaskDetail } from "../components/organizer/OrganizerTaskDetail";
import { TaskFormTab } from "../components/organizer/TaskFormTab";
import { ReportsQueueTab } from "../components/organizer/ReportsQueueTab";

interface Props {
  organizer: User;
  refreshTick: number;
  onDataChange: () => void;
}

type OrganizerTab = "my_tasks" | "create_task" | "reports_queue";

export function OrganizerPage({ organizer, refreshTick, onDataChange }: Props) {
  const organizerId = organizer.id;
  const [activeTab, setActiveTab] = useState<OrganizerTab>("my_tasks");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [reportsTaskFilter, setReportsTaskFilter] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    const [t, s] = await Promise.all([
      api.getTasks("organizer", undefined, organizerId),
      api.getSubmissions({ organizerId }),
    ]);
    setTasks(t);
    setSubmissions(s);
    setLoadError(false);
  }, [organizerId]);

  useEffect(() => {
    load().catch(() => setLoadError(true)).finally(() => setLoading(false));
  }, [load, refreshTick]);

  const selectedTask = selectedTaskId !== null ? tasks.find((t) => t.id === selectedTaskId) ?? null : null;
  const pendingReportsCount = submissions.filter((s) => s.status === "pending_organizer").length;
  const rejectedTasksCount = tasks.filter((t) => t.status === "rejected").length;

  const handleCompleteTask = async (task: Task) => {
    const updated = await api.completeTask(task.id);
    setNotice(`Задание «${updated.title}» отмечено завершённым и скрыто из каталога новых записей.`);
    await load();
    onDataChange();
  };

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-[var(--kzn-navy)] sm:text-[28px]">{organizer.name}</h1>

      {/* Subpage navigation (3 subpages) */}
      <nav className="flex flex-wrap gap-2 rounded-2xl border border-[var(--kzn-border)] bg-white p-1.5">
        <button
          type="button"
          onClick={() => {
            setActiveTab("my_tasks");
            setSelectedTaskId(null);
            setEditingTask(null);
            setNotice(null);
          }}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
            activeTab === "my_tasks"
              ? "bg-[var(--kzn-blue)] text-white shadow-xs"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <ClipboardList className="h-4 w-4" />
          <span>Мои задания ({tasks.length})</span>
          {rejectedTasksCount > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                activeTab === "my_tasks" ? "bg-white/25 text-white" : "bg-red-100 text-red-700"
              }`}
            >
              {rejectedTasksCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("create_task");
            setSelectedTaskId(null);
            setNotice(null);
          }}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
            activeTab === "create_task"
              ? "bg-[var(--kzn-blue)] text-white shadow-xs"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <PlusCircle className="h-4 w-4" />
          <span>{editingTask ? `Редактирование #${editingTask.id}` : "Создать задание"}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("reports_queue");
            setSelectedTaskId(null);
            setEditingTask(null);
            setReportsTaskFilter(null);
            setNotice(null);
          }}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
            activeTab === "reports_queue"
              ? "bg-[var(--kzn-blue)] text-white shadow-xs"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <Inbox className="h-4 w-4" />
          <span>Отчёты на проверку</span>
          {pendingReportsCount > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                activeTab === "reports_queue" ? "bg-white/25 text-white" : "bg-amber-400 text-slate-950"
              }`}
            >
              {pendingReportsCount}
            </span>
          )}
        </button>
      </nav>

      {notice && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {notice}
        </div>
      )}

      {activeTab !== "create_task" && loading ? (
        <p role="status" className="py-5 text-sm text-slate-600">Загрузка кабинета…</p>
      ) : activeTab !== "create_task" && loadError ? (
        <p role="alert" className="py-5 text-sm text-red-800">Не удалось загрузить задания и отчёты.</p>
      ) : activeTab === "my_tasks" && selectedTask ? (
        <OrganizerTaskDetail
          task={selectedTask}
          submissions={submissions}
          onBack={() => setSelectedTaskId(null)}
          onEdit={(task) => {
            setEditingTask(task);
            setSelectedTaskId(null);
            setActiveTab("create_task");
          }}
          onComplete={handleCompleteTask}
          onOpenReports={(taskId) => {
            setReportsTaskFilter(taskId);
            setSelectedTaskId(null);
            setActiveTab("reports_queue");
          }}
        />
      ) : activeTab === "my_tasks" ? (
        <MyTasksTab
          tasks={tasks}
          onOpenTask={(task) => {
            setSelectedTaskId(task.id);
            setNotice(null);
          }}
          onEditTask={(task) => {
            setEditingTask(task);
            setActiveTab("create_task");
          }}
          onCreateNew={() => {
            setEditingTask(null);
            setActiveTab("create_task");
          }}
        />
      ) : activeTab === "create_task" ? (
        <TaskFormTab
          organizerId={organizerId}
          editingTask={editingTask}
          onCancelEdit={() => {
            setEditingTask(null);
            setActiveTab("my_tasks");
          }}
          onSaved={async () => {
            await load();
            onDataChange();
          }}
          onGoToMyTasks={() => {
            setEditingTask(null);
            setActiveTab("my_tasks");
          }}
        />
      ) : (
        <ReportsQueueTab
          submissions={submissions}
          filterTaskId={reportsTaskFilter}
          onClearTaskFilter={() => setReportsTaskFilter(null)}
          onReviewed={async (msg) => {
            setNotice(msg);
            await load();
            onDataChange();
          }}
        />
      )}
    </div>
  );
}

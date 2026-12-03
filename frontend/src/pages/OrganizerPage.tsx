import { useCallback, useEffect, useState } from "react";
import { ClipboardList, PlusCircle, Inbox } from "lucide-react";
import { api } from "../api/client";
import type { Submission, Task } from "../types";
import { MyTasksTab } from "../components/organizer/MyTasksTab";
import { TaskFormTab } from "../components/organizer/TaskFormTab";
import { ReportsQueueTab } from "../components/organizer/ReportsQueueTab";

interface Props {
  refreshTick: number;
  onDataChange: () => void;
}

type OrganizerTab = "my_tasks" | "create_task" | "reports_queue";

export function OrganizerPage({ refreshTick, onDataChange }: Props) {
  const [activeTab, setActiveTab] = useState<OrganizerTab>("my_tasks");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [t, s] = await Promise.all([
      api.getTasks("organizer", undefined, 2),
      api.getSubmissions({ organizerId: 2 }),
    ]);
    setTasks(t);
    setSubmissions(s);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const pendingReportsCount = submissions.filter((s) => s.status === "pending_organizer").length;
  const rejectedTasksCount = tasks.filter((t) => t.status === "rejected").length;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-[var(--kzn-navy)]">Кабинет организатора</h1>
        <p className="text-sm text-slate-600">
          Управление городскими заданиями, отправка на модерацию и проверка отчётов жителей
        </p>
      </div>

      {/* Subpage navigation (3 subpages) */}
      <nav className="flex flex-wrap gap-2 rounded-2xl border border-[var(--kzn-border)] bg-white p-1.5">
        <button
          type="button"
          onClick={() => {
            setActiveTab("my_tasks");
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
            setNotice(null);
          }}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
            activeTab === "create_task"
              ? "bg-[var(--kzn-blue)] text-white shadow-xs"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <PlusCircle className="h-4 w-4" />
          <span>{editingTask ? `Доработка #${editingTask.id}` : "Создать задание"}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("reports_queue");
            setEditingTask(null);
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

      {activeTab === "my_tasks" && (
        <MyTasksTab
          tasks={tasks}
          onEditRejected={(task) => {
            setEditingTask(task);
            setActiveTab("create_task");
          }}
          onCreateNew={() => {
            setEditingTask(null);
            setActiveTab("create_task");
          }}
        />
      )}

      {activeTab === "create_task" && (
        <TaskFormTab
          editingTask={editingTask}
          onCancelEdit={() => setEditingTask(null)}
          onSaved={async () => {
            await load();
            onDataChange();
          }}
          onGoToMyTasks={() => {
            setEditingTask(null);
            setActiveTab("my_tasks");
          }}
        />
      )}

      {activeTab === "reports_queue" && (
        <ReportsQueueTab
          submissions={submissions}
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

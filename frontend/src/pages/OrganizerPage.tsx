import { useCallback, useEffect, useState } from "react";
import { ClipboardList, PlusCircle, Inbox } from "lucide-react";
import { api } from "../api/client";
import type { Submission, Task, User } from "../types";
import { returnToPage, type OrganizerRoute } from "../navigation";
import { MyTasksTab } from "../components/organizer/MyTasksTab";
import { OrganizerTaskDetail } from "../components/organizer/OrganizerTaskDetail";
import { TaskFormTab } from "../components/organizer/TaskFormTab";
import { ReportsQueueTab } from "../components/organizer/ReportsQueueTab";
import { AutoApprovalSwitch } from "../components/AutoApprovalSwitch";

interface Props {
  route: OrganizerRoute;
  organizer: User;
  refreshTick: number;
  onDataChange: () => void;
}

export function OrganizerPage({ route, organizer, refreshTick, onDataChange }: Props) {
  const organizerId = organizer.id;
  const { view, taskId } = route;
  const basePath = `/organizer/${organizerId}`;
  const tasksPath = `${basePath}/tasks`;
  const createPath = `${tasksPath}/new`;
  const reportsPath = `${basePath}/reports`;
  const activeTab = view === "reports" ? "reports_queue" : view === "create" || view === "edit" ? "create_task" : "my_tasks";
  const [tasks, setTasks] = useState<Task[]>([]);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    const [t, s] = await Promise.all([
      api.getTasks("organizer", undefined, organizerId),
      api.getSubmissions({ organizerId }),
    ]);
    setTasks(t);
    if (view === "edit") {
      setEditingTask((draft) => draft ?? t.find((task) => task.id === taskId) ?? null);
    }
    setSubmissions(s);
    setLoadError(false);
  }, [organizerId, taskId, view]);

  useEffect(() => {
    load().catch(() => setLoadError(true)).finally(() => setLoading(false));
  }, [load, refreshTick]);

  const selectedTask = tasks.find((task) => task.id === taskId) ?? null;
  const taskNotFound = taskId !== null && !selectedTask;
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
        <a
          href={tasksPath}
          aria-current={activeTab === "my_tasks" ? "page" : undefined}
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
        </a>

        <a
          href={editingTask ? `${tasksPath}/${editingTask.id}/edit` : createPath}
          aria-current={activeTab === "create_task" ? "page" : undefined}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
            activeTab === "create_task"
              ? "bg-[var(--kzn-blue)] text-white shadow-xs"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <PlusCircle className="h-4 w-4" />
          <span>{editingTask ? `Редактирование #${editingTask.id}` : "Создать задание"}</span>
        </a>

        <a
          href={reportsPath}
          aria-current={activeTab === "reports_queue" ? "page" : undefined}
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
        </a>
      </nav>

      <AutoApprovalSwitch key={organizerId} organizerId={organizerId} refreshTick={refreshTick} />

      {notice && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {notice}
        </div>
      )}

      {view !== "create" && loading ? (
        <p role="status" className="py-5 text-sm text-slate-600">Загрузка кабинета…</p>
      ) : view !== "create" && loadError ? (
        <p role="alert" className="py-5 text-sm text-red-800">Не удалось загрузить задания и отчёты.</p>
      ) : taskNotFound ? (
        <p role="alert" className="py-5 text-sm text-red-800">Задание этой организации не найдено.</p>
      ) : view === "detail" && selectedTask ? (
        <OrganizerTaskDetail
          task={selectedTask}
          submissions={submissions}
          onBack={() => returnToPage(tasksPath)}
          onEdit={(task) => window.location.assign(`${tasksPath}/${task.id}/edit`)}
          onComplete={handleCompleteTask}
          onOpenReports={(taskId) => window.location.assign(`${reportsPath}?task=${taskId}`)}
        />
      ) : activeTab === "my_tasks" ? (
        <MyTasksTab
          tasks={tasks}
          onOpenTask={(task) => window.location.assign(`${tasksPath}/${task.id}`)}
          onEditTask={(task) => window.location.assign(`${tasksPath}/${task.id}/edit`)}
          onCreateNew={() => window.location.assign(createPath)}
        />
      ) : activeTab === "create_task" ? (
        <TaskFormTab
          organizerId={organizerId}
          editingTask={editingTask}
          onCancelEdit={() => window.location.assign(tasksPath)}
          onSaved={async () => {
            await load();
            onDataChange();
          }}
          onGoToMyTasks={() => window.location.assign(tasksPath)}
        />
      ) : (
        <ReportsQueueTab
          submissions={submissions}
          filterTaskId={taskId}
          onClearTaskFilter={() => window.location.assign(reportsPath)}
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

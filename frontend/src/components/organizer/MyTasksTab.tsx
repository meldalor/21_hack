import { ChevronRight, Edit3 } from "lucide-react";
import type { Task } from "../../types";
import { OrganizerTaskOverview } from "./OrganizerTaskOverview";

interface Props {
  tasks: Task[];
  onOpenTask: (task: Task) => void;
  onEditTask: (task: Task) => void;
  onCreateNew: () => void;
}

export function MyTasksTab({ tasks, onOpenTask, onEditTask, onCreateNew }: Props) {
  if (tasks.length === 0) {
    return (
      <div className="kzn-card space-y-3 p-8 text-center">
        <p className="text-sm text-slate-600">У организации пока нет заданий.</p>
        <button type="button" onClick={onCreateNew} className="kzn-btn-primary px-4 py-2 text-sm">
          Создать первое задание
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {tasks.map((task) => (
        <article key={task.id} className="kzn-card space-y-4 p-4 sm:px-6 sm:py-5">
          <OrganizerTaskOverview task={task} onOpen={() => onOpenTask(task)} />

          {task.status === "rejected" && task.moderation_comment && (
            <p className="border-l-2 border-red-300 pl-3 text-sm text-red-900">
              <span className="font-semibold">Комментарий модератора. </span>
              {task.moderation_comment}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenTask(task)}
              className="kzn-btn-secondary inline-flex items-center gap-1 px-3 py-2 text-sm"
            >
              Открыть задание
              <ChevronRight aria-hidden="true" className="h-4 w-4" />
            </button>
            {task.status !== "completed" && (
              <button
                type="button"
                onClick={() => onEditTask(task)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-[var(--kzn-blue)] hover:bg-[var(--kzn-bg)]"
              >
                <Edit3 aria-hidden="true" className="h-4 w-4" />
                {task.status === "rejected" ? "Исправить" : "Редактировать"}
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

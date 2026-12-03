import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Compass, ClipboardCheck, Award } from "lucide-react";
import { api } from "../api/client";
import type { ParticipationBucket, ParticipationsResponse, Task, UserProfile } from "../types";
import { CatalogView, type CatalogFilter } from "../components/resident/CatalogView";
import { MyTasksView } from "../components/resident/MyTasksView";
import { RewardsView } from "../components/resident/RewardsView";
import { TaskDetailView } from "../components/resident/TaskDetailView";

interface Props {
  refreshTick: number;
  onDataChange: () => void;
}

type ResidentSubpage = "catalog" | "my_tasks" | "rewards";

interface ReturnContext {
  subpage: ResidentSubpage;
  myTasksTab?: ParticipationBucket;
  scrollY: number;
}

export function ResidentPage({ refreshTick, onDataChange }: Props) {
  const [subpage, setSubpage] = useState<ResidentSubpage>("catalog");
  const [catalogFilter, setCatalogFilter] = useState<CatalogFilter>("all");
  const [myTasksTab, setMyTasksTab] = useState<ParticipationBucket>("in_progress");
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);

  const returnContextRef = useRef<ReturnContext>({ subpage: "catalog", scrollY: 0 });

  const [tasks, setTasks] = useState<Task[]>([]);
  const [participations, setParticipations] = useState<ParticipationsResponse | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const load = useCallback(async () => {
    const [t, p, prof] = await Promise.all([
      api.getTasks("resident", undefined, undefined, 1),
      api.getParticipations(1),
      api.getProfile(1),
    ]);
    setTasks(t);
    setParticipations(p);
    setProfile(prof);
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  const participationMap = useMemo(() => {
    const map: Record<number, string> = {};
    if (!participations) return map;
    [...participations.in_progress, ...participations.in_review, ...participations.archive].forEach((item) => {
      map[item.task_id] = item.effective_status;
    });
    return map;
  }, [participations]);

  const openFromCatalog = (taskId: number) => {
    returnContextRef.current = {
      subpage: "catalog",
      scrollY: window.scrollY,
    };
    setSelectedTaskId(taskId);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const openFromMyTasks = (taskId: number, fromBucket: ParticipationBucket) => {
    returnContextRef.current = {
      subpage: "my_tasks",
      myTasksTab: fromBucket,
      scrollY: window.scrollY,
    };
    setSelectedTaskId(taskId);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const openFromRewards = (taskId: number) => {
    returnContextRef.current = {
      subpage: "rewards",
      scrollY: window.scrollY,
    };
    setSelectedTaskId(taskId);
    window.scrollTo({ top: 0, behavior: "instant" });
  };

  const handleBackFromDetail = () => {
    const ctx = returnContextRef.current;
    setSelectedTaskId(null);
    setSubpage(ctx.subpage);
    if (ctx.myTasksTab) {
      setMyTasksTab(ctx.myTasksTab);
    }
    requestAnimationFrame(() => {
      window.scrollTo({ top: ctx.scrollY, behavior: "instant" });
    });
  };

  const myTasksActiveCount =
    (participations?.counts.in_progress ?? 0) + (participations?.counts.in_review ?? 0);

  return (
    <div className="space-y-5">
      {/* Shared Resident Navigation: Задания | Мои задания | Награды */}
      <nav
        aria-label="Навигация кабинета жителя"
        className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[var(--kzn-border)] bg-[var(--kzn-surface)] p-1.5 shadow-[var(--kzn-shadow-m)] sm:inline-flex sm:gap-2"
      >
        <button
          type="button"
          onClick={() => {
            setSelectedTaskId(null);
            setSubpage("catalog");
          }}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm ${
            subpage === "catalog" && selectedTaskId === null
              ? "bg-[var(--kzn-blue)] text-white"
              : "text-[var(--kzn-navy)] hover:bg-[var(--kzn-cell-hover)]"
          }`}
        >
          <Compass className="h-4 w-4 shrink-0" />
          <span className="truncate">Задания</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedTaskId(null);
            setSubpage("my_tasks");
          }}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm ${
            subpage === "my_tasks" && selectedTaskId === null
              ? "bg-[var(--kzn-blue)] text-white"
              : "text-[var(--kzn-navy)] hover:bg-[var(--kzn-cell-hover)]"
          }`}
        >
          <ClipboardCheck className="h-4 w-4 shrink-0" />
          <span className="truncate">Мои задания</span>
          {myTasksActiveCount > 0 && (
            <span
              className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                subpage === "my_tasks" && selectedTaskId === null
                  ? "bg-white/20 text-white"
                  : "bg-[var(--kzn-secondary-bg)] text-[var(--kzn-navy)]"
              }`}
            >
              {myTasksActiveCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedTaskId(null);
            setSubpage("rewards");
          }}
          className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm ${
            subpage === "rewards" && selectedTaskId === null
              ? "bg-[var(--kzn-blue)] text-white"
              : "text-[var(--kzn-navy)] hover:bg-[var(--kzn-cell-hover)]"
          }`}
        >
          <Award className="h-4 w-4 shrink-0" />
          <span className="truncate">Награды</span>
        </button>
      </nav>

      {/* Active view or Task Detail */}
      {selectedTaskId !== null ? (
        <TaskDetailView
          taskId={selectedTaskId}
          backLabel={returnContextRef.current.subpage === "rewards" ? "Назад к наградам" : "Назад к заданиям"}
          onBack={handleBackFromDetail}
          onDataChange={() => {
            load();
            onDataChange();
          }}
        />
      ) : subpage === "catalog" ? (
        <CatalogView
          tasks={tasks}
          filter={catalogFilter}
          onFilterChange={setCatalogFilter}
          onOpenTask={openFromCatalog}
          participationMap={participationMap}
        />
      ) : subpage === "my_tasks" ? (
        <MyTasksView
          data={participations}
          activeTab={myTasksTab}
          onTabChange={setMyTasksTab}
          onOpenTask={openFromMyTasks}
          onGoToCatalog={() => setSubpage("catalog")}
        />
      ) : (
        <RewardsView profile={profile} onOpenTask={openFromRewards} />
      )}
    </div>
  );
}

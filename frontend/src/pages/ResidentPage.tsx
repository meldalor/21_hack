import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Compass, ClipboardCheck, Award, ShoppingBag } from "lucide-react";
import { api } from "../api/client";
import type { ParticipationsResponse, Task, UserProfile } from "../types";
import { catalogPath, myTasksPath, returnToPage, type ResidentRoute } from "../navigation";
import { CatalogView } from "../components/resident/CatalogView";
import { MyTasksView } from "../components/resident/MyTasksView";
import { RewardsView } from "../components/resident/RewardsView";
import { ShopView } from "../components/resident/ShopView";
import { TaskDetailView } from "../components/resident/TaskDetailView";

interface Props {
  route: ResidentRoute;
  residentId: number;
  refreshTick: number;
  onDataChange: () => void;
}

export function ResidentPage({ route, residentId, refreshTick, onDataChange }: Props) {
  const { view: subpage, taskId: selectedTaskId, filter: catalogFilter, bucket: myTasksTab } = route;
  const catalogListRef = useRef<HTMLElement>(null);
  const restoredCatalogScroll = useRef(false);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [participations, setParticipations] = useState<ParticipationsResponse | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const load = useCallback(async () => {
    const [t, p, prof] = await Promise.all([
      api.getTasks("resident", undefined, undefined, residentId),
      api.getParticipations(residentId),
      api.getProfile(residentId),
    ]);
    setTasks(t);
    setParticipations(p);
    setProfile(prof);
  }, [residentId]);

  useEffect(() => {
    if (subpage !== "shop") load();
  }, [load, refreshTick, subpage]);

  useLayoutEffect(() => {
    if (restoredCatalogScroll.current || !catalogListRef.current || tasks.length === 0) return;
    if (window.history.state?.catalogResidentId === residentId) {
      catalogListRef.current.scrollTop = window.history.state.catalogScrollTop;
    }
    restoredCatalogScroll.current = true;
  }, [residentId, tasks.length]);

  useEffect(() => {
    const list = catalogListRef.current;
    if (!list) return;
    const saveScroll = () => window.history.replaceState({
      ...window.history.state,
      catalogResidentId: residentId,
      catalogScrollTop: list.scrollTop,
    }, "");
    window.addEventListener("pagehide", saveScroll);
    return () => window.removeEventListener("pagehide", saveScroll);
  }, [residentId]);

  const participationMap = useMemo(() => {
    const map: Record<number, string> = {};
    if (!participations) return map;
    [...participations.in_progress, ...participations.in_review, ...participations.archive].forEach((item) => {
      map[item.task_id] = item.effective_status;
    });
    return map;
  }, [participations]);

  const detailReturn = {
    catalog: { path: catalogPath(catalogFilter), label: "Назад к заданиям" },
    my_tasks: { path: myTasksPath(myTasksTab), label: "Назад к моим заданиям" },
    rewards: { path: "/rewards", label: "Назад к наградам" },
    shop: { path: "/shop", label: "Назад в магазин" },
  };
  const myTasksActiveCount =
    (participations?.counts.in_progress ?? 0) + (participations?.counts.in_review ?? 0);

  return (
    <div className="space-y-4">
      {/* Shared Resident Navigation: Задания | Мои задания | Награды */}
      <nav
        aria-label="Навигация кабинета жителя"
        className="grid grid-cols-4 gap-1.5 rounded-2xl border border-[var(--kzn-border)] bg-[var(--kzn-surface)] p-1.5 shadow-[var(--kzn-shadow-m)] sm:gap-2"
      >
        <a
          href="/tasks"
          aria-current={subpage === "catalog" && selectedTaskId === null ? "page" : undefined}
          className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl px-1 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm ${
            subpage === "catalog" && selectedTaskId === null
              ? "bg-[var(--kzn-blue)] text-white"
              : "text-[var(--kzn-navy)] hover:bg-[var(--kzn-cell-hover)]"
          }`}
        >
          <Compass aria-hidden="true" className="hidden h-4 w-4 shrink-0 sm:block" />
          <span>Задания</span>
        </a>

        <a
          href="/my-tasks"
          aria-current={subpage === "my_tasks" && selectedTaskId === null ? "page" : undefined}
          className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl px-1 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm ${
            subpage === "my_tasks" && selectedTaskId === null
              ? "bg-[var(--kzn-blue)] text-white"
              : "text-[var(--kzn-navy)] hover:bg-[var(--kzn-cell-hover)]"
          }`}
        >
          <ClipboardCheck aria-hidden="true" className="hidden h-4 w-4 shrink-0 sm:block" />
          <span className="text-center">Мои задания</span>
          {myTasksActiveCount > 0 && (
            <span
              className={`rounded px-1.5 py-0.5 text-[11px] font-bold max-[389px]:sr-only ${
                subpage === "my_tasks" && selectedTaskId === null
                  ? "bg-white/20 text-white"
                  : "bg-[var(--kzn-secondary-bg)] text-[var(--kzn-navy)]"
              }`}
            >
              {myTasksActiveCount}
            </span>
          )}
        </a>

        <a
          href="/rewards"
          aria-current={subpage === "rewards" && selectedTaskId === null ? "page" : undefined}
          className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl px-1 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm ${
            subpage === "rewards" && selectedTaskId === null
              ? "bg-[var(--kzn-blue)] text-white"
              : "text-[var(--kzn-navy)] hover:bg-[var(--kzn-cell-hover)]"
          }`}
        >
          <Award aria-hidden="true" className="hidden h-4 w-4 shrink-0 sm:block" />
          <span>Награды</span>
        </a>

        <a
          href="/shop"
          aria-current={subpage === "shop" ? "page" : undefined}
          className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl px-1 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm ${
            subpage === "shop"
              ? "bg-[var(--kzn-blue)] text-white"
              : "text-[var(--kzn-navy)] hover:bg-[var(--kzn-cell-hover)]"
          }`}
        >
          <ShoppingBag aria-hidden="true" className="hidden h-4 w-4 shrink-0 sm:block" />
          <span>Магазин</span>
        </a>
      </nav>

      {/* Active view or Task Detail */}
      {selectedTaskId !== null ? (
        <TaskDetailView
          taskId={selectedTaskId}
          backLabel={detailReturn[subpage].label}
          onBack={() => returnToPage(detailReturn[subpage].path)}
          residentId={residentId}
          onDataChange={() => {
            load();
            onDataChange();
          }}
        />
      ) : subpage === "catalog" ? (
        <CatalogView
          listRef={catalogListRef}
          tasks={tasks}
          filter={catalogFilter}
          onFilterChange={(filter) => window.location.assign(catalogPath(filter))}
          onOpenTask={(taskId) => window.location.assign(catalogPath(catalogFilter, taskId))}
          participationMap={participationMap}
        />
      ) : subpage === "my_tasks" ? (
        <MyTasksView
          data={participations}
          activeTab={myTasksTab}
          onTabChange={(bucket) => {
            if (bucket !== myTasksTab) window.location.assign(myTasksPath(bucket));
          }}
          onGoToCatalog={() => window.location.assign("/tasks")}
        />
      ) : subpage === "shop" ? (
        <ShopView residentId={residentId} refreshTick={refreshTick} onDataChange={onDataChange} />
      ) : (
        <RewardsView profile={profile} onOpenTask={(taskId) => window.location.assign(`/rewards/${taskId}`)} />
      )}
    </div>
  );
}

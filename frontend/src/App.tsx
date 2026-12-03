import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, ShieldCheck, Smartphone, Briefcase, Check, ChevronDown } from "lucide-react";
import { api } from "./api/client";
import type { ModerationStats, Role, User } from "./types";
import { ResidentPage } from "./pages/ResidentPage";
import { OrganizerPage } from "./pages/OrganizerPage";
import { ModeratorPage } from "./pages/ModeratorPage";
import { readRoute } from "./navigation";

const ROLE_META: { role: Role; label: string; subtitle: string; icon: typeof Smartphone }[] = [
  { role: "resident", label: "Житель", subtitle: "Мобильный кабинет", icon: Smartphone },
  { role: "organizer", label: "Организатор", subtitle: "Задания и отчёты", icon: Briefcase },
  { role: "moderator", label: "Модератор", subtitle: "Очередь и ИИ-контроль", icon: ShieldCheck },
];
const RESIDENT_STORAGE_KEY = "selectedResidentId";

export default function App() {
  const [route] = useState(() => readRoute(window.location));
  const { role } = route;
  const [residentId, setResidentId] = useState(() => Number(sessionStorage.getItem(RESIDENT_STORAGE_KEY)));
  const [organizersOpen, setOrganizersOpen] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [stats, setStats] = useState<ModerationStats | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [resetting, setResetting] = useState(false);
  const organizerMenuRef = useRef<HTMLDivElement>(null);
  const organizerButtonRef = useRef<HTMLButtonElement>(null);

  const loadHeaderData = useCallback(async () => {
    try {
      const [u, s] = await Promise.all([api.getUsers(), api.getStats()]);
      setUsers(u);
      setStats(s);
    } catch {
      // backend might still be starting
    }
  }, []);

  useEffect(() => {
    loadHeaderData();
  }, [loadHeaderData, refreshTick]);

  useEffect(() => {
    if (!organizersOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !organizerMenuRef.current?.contains(event.target)) {
        setOrganizersOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOrganizersOpen(false);
        organizerButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [organizersOpen]);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const refreshRestoredPage = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setOrganizersOpen(false);
        setResidentId(Number(sessionStorage.getItem(RESIDENT_STORAGE_KEY)));
        triggerRefresh();
      }
    };
    window.addEventListener("pageshow", refreshRestoredPage);
    return () => window.removeEventListener("pageshow", refreshRestoredPage);
  }, [triggerRefresh]);

  const handleReset = async () => {
    setResetting(true);
    try {
      await api.resetDemo();
      if (route.role === "resident" && route.taskId !== null) {
        const basePath =
          route.view === "my_tasks" ? "/my-tasks" : route.view === "rewards" ? "/rewards" : "/tasks";
        window.location.assign(basePath);
        return;
      }
      if (route.role === "organizer" && route.taskId !== null) {
        window.location.assign(`/organizer/${route.organizerId}/tasks`);
        return;
      }
      if (route.role === "not_found") {
        window.location.assign("/tasks");
        return;
      }
      triggerRefresh();
    } finally {
      setResetting(false);
    }
  };

  const organizers = users.filter((user) => user.role === "organizer");
  const residents = users.filter((user) => user.role === "resident");
  const organizer = route.role === "organizer" ? organizers.find((user) => user.id === route.organizerId) : undefined;
  const resident = residents.find((user) => user.id === residentId) ?? residents[0];
  const currentUser = role === "organizer" ? organizer : role === "resident" ? resident : users.find((user) => user.role === role);
  const accountName = role === "moderator" ? "Модератор" : currentUser?.name;

  return (
    <div className="min-h-screen bg-[var(--kzn-bg)] text-[var(--kzn-text)]">
      <header className="sticky top-0 z-30 border-b border-slate-800/40 bg-[var(--kzn-navy)] text-white shadow-sm">
        <div className="mx-auto grid max-w-[90rem] grid-cols-2 items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-8 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:px-12">
          <div className="text-xl leading-tight font-bold tracking-tight sm:text-2xl xl:text-3xl">Город говорит спасибо</div>

          <div className="col-span-2 flex min-w-0 justify-center lg:col-span-1">
            <nav aria-label="Роли" className="relative flex max-w-full rounded-xl bg-white/10 p-1">
              {ROLE_META.map((item) => {
                const Icon = item.icon;
                const active = role === item.role;
                const isOrganizer = item.role === "organizer";
                const badgeCount =
                  item.role === "moderator"
                    ? (stats?.pending_tasks ?? 0) + (stats?.escalated_submissions ?? 0)
                    : isOrganizer && !active
                    ? stats?.pending_organizer_submissions ?? 0
                    : 0;
                const button = (
                  <button
                    type="button"
                    ref={isOrganizer ? organizerButtonRef : undefined}
                    aria-current={active ? "true" : undefined}
                    aria-expanded={isOrganizer ? organizersOpen : undefined}
                    aria-controls={isOrganizer && organizersOpen ? "organizer-switcher" : undefined}
                    onClick={() => {
                      if (isOrganizer) {
                        setOrganizersOpen((open) => !open);
                      } else {
                        setOrganizersOpen(false);
                        window.location.assign(item.role === "resident" ? "/tasks" : "/moderator");
                      }
                    }}
                    className={`flex items-center gap-1 rounded-lg px-1.5 py-1.5 text-xs font-semibold transition sm:gap-1.5 sm:px-3 sm:text-sm ${
                      active
                        ? "bg-[var(--kzn-green)] text-white shadow-sm"
                        : "text-slate-200 hover:bg-white/10"
                    }`}
                  >
                    <Icon aria-hidden="true" className="hidden h-4 w-4 sm:block" />
                    <span>{item.label}</span>
                    {isOrganizer && <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 opacity-80" />}
                    {badgeCount > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[11px] font-bold max-[359px]:sr-only ${
                          active ? "bg-white/25 text-white" : "bg-amber-400 text-slate-950"
                        }`}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
                return (
                  <div key={item.role} ref={isOrganizer ? organizerMenuRef : undefined}>
                    {button}
                    {isOrganizer && organizersOpen && (
                      <div
                        id="organizer-switcher"
                        className="absolute left-0 top-full z-40 mt-2 w-72 max-w-full rounded-xl border border-[var(--kzn-border)] bg-white p-1.5 text-[var(--kzn-navy)] shadow-lg"
                      >
                        {organizers.length === 0 && (
                          <p className="px-3 py-2 text-sm text-slate-600">Организации пока недоступны</p>
                        )}
                        {organizers.map((organization) => {
                          const selected = active && organizer?.id === organization.id;
                          return (
                            <a
                              key={organization.id}
                              href={`/organizer/${organization.id}/tasks`}
                              aria-current={selected ? "true" : undefined}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-[var(--kzn-bg)] ${
                                selected ? "bg-[var(--kzn-secondary-bg)]" : ""
                              }`}
                            >
                              <span className="min-w-0">
                                <span className="block text-sm font-semibold">{organization.name}</span>
                                {organization.department && (
                                  <span className="mt-0.5 block text-xs text-slate-600">{organization.department}</span>
                                )}
                              </span>
                              {selected && <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--kzn-blue)]" />}
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          </div>

          <div className="col-start-2 row-start-1 flex min-w-0 items-center justify-end gap-2 lg:col-start-3 lg:gap-3">
            <button
              type="button"
              onClick={handleReset}
              disabled={resetting}
              title="Сбросить демо-данные к исходному состоянию"
              aria-label="Сбросить демо-данные"
              className="shrink-0 rounded-lg border border-white/20 bg-white/5 p-2 text-slate-200 transition hover:bg-white/15 disabled:opacity-50"
            >
              <RotateCcw aria-hidden="true" className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
            </button>
            <div className="min-w-0 text-right">
              {role === "resident" && residents.length > 1 ? (
                <select
                  aria-label="Выбрать жителя"
                  value={resident?.id ?? ""}
                  onChange={(event) => {
                    sessionStorage.setItem(RESIDENT_STORAGE_KEY, event.target.value);
                    setResidentId(Number(event.target.value));
                  }}
                  className="w-full max-w-48 cursor-pointer rounded-lg border border-white/20 bg-white/10 px-1.5 py-1 text-xs font-medium text-white sm:px-2 sm:text-sm"
                >
                  {residents.map((item) => (
                    <option key={item.id} value={item.id} className="text-slate-900">
                      {item.name} · {item.points_balance} б.
                    </option>
                  ))}
                </select>
              ) : (
                <div className="text-xs font-semibold sm:text-sm">{accountName || "Демо-прототип"}</div>
              )}
              {role === "resident" && currentUser?.department && (
                <div className="hidden truncate text-xs text-slate-300 lg:block" title={currentUser.department}>
                  {currentUser.department}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className={role === "resident" ? "mx-auto max-w-[90rem] px-4 py-4 sm:px-8 lg:px-12" : "mx-auto max-w-6xl px-4 py-6"}>
        {route.role === "resident" && resident && (
          <ResidentPage key={resident.id} route={route} residentId={resident.id} refreshTick={refreshTick} onDataChange={triggerRefresh} />
        )}
        {route.role === "organizer" && organizer && (
          <OrganizerPage route={route} organizer={organizer} refreshTick={refreshTick} onDataChange={triggerRefresh} />
        )}
        {route.role === "moderator" && <ModeratorPage refreshTick={refreshTick} onDataChange={triggerRefresh} />}
        {(route.role === "not_found" || (route.role === "organizer" && users.length > 0 && !organizer)) && (
          <section className="kzn-card space-y-3 p-6">
            <h1 className="text-xl font-semibold">Страница не найдена</h1>
            <a href="/tasks" className="font-semibold text-[var(--kzn-blue)] hover:underline">Открыть задания</a>
          </section>
        )}
      </main>
    </div>
  );
}

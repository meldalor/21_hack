import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, ShieldCheck, Smartphone, Briefcase, Check, ChevronDown } from "lucide-react";
import { api } from "./api/client";
import type { ModerationStats, Role, User } from "./types";
import { ResidentPage } from "./pages/ResidentPage";
import { OrganizerPage } from "./pages/OrganizerPage";
import { ModeratorPage } from "./pages/ModeratorPage";
import { NAVIGATE_EVENT, navigate, readRoute } from "./navigation";

const ROLE_META: { role: Role; label: string; subtitle: string; icon: typeof Smartphone }[] = [
  { role: "resident", label: "Житель", subtitle: "Мобильный кабинет", icon: Smartphone },
  { role: "organizer", label: "Организатор", subtitle: "Задания и отчёты", icon: Briefcase },
  { role: "moderator", label: "Модератор", subtitle: "Очередь и ИИ-контроль", icon: ShieldCheck },
];
const RESIDENT_STORAGE_KEY = "selectedResidentId";

export default function App() {
  const [route, setRoute] = useState(() => readRoute(window.location));
  const { role } = route;
  const [residentId, setResidentId] = useState(() => Number(sessionStorage.getItem(RESIDENT_STORAGE_KEY)));
  const [openRole, setOpenRole] = useState<"resident" | "organizer" | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [stats, setStats] = useState<ModerationStats | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [resetting, setResetting] = useState(false);
  const openMenuRef = useRef<HTMLDivElement>(null);
  const openMenuButtonRef = useRef<HTMLButtonElement>(null);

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
    const syncRoute = () => {
      setRoute(readRoute(window.location));
      setOpenRole(null);
    };
    const handleInternalLinkClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#")) return;
      let target: URL;
      try {
        target = new URL(anchor.href, window.location.origin);
      } catch {
        return;
      }
      if (target.origin !== window.location.origin) return;
      if (target.pathname.startsWith("/api/") || target.pathname.startsWith("/uploads/")) return;
      event.preventDefault();
      navigate(`${target.pathname}${target.search}${target.hash}`);
    };
    window.addEventListener("popstate", syncRoute);
    window.addEventListener(NAVIGATE_EVENT, syncRoute);
    document.addEventListener("click", handleInternalLinkClick);
    return () => {
      window.removeEventListener("popstate", syncRoute);
      window.removeEventListener(NAVIGATE_EVENT, syncRoute);
      document.removeEventListener("click", handleInternalLinkClick);
    };
  }, []);

  useEffect(() => {
    loadHeaderData();
  }, [loadHeaderData, refreshTick, route]);

  useEffect(() => {
    if (!openRole) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !openMenuRef.current?.contains(event.target)) {
        setOpenRole(null);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        openMenuButtonRef.current?.focus();
        setOpenRole(null);
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [openRole]);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    const refreshRestoredPage = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setOpenRole(null);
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
        navigate(basePath);
        triggerRefresh();
        return;
      }
      if (route.role === "organizer" && route.taskId !== null) {
        navigate(`/organizer/${route.organizerId}/tasks`);
        triggerRefresh();
        return;
      }
      if (route.role === "not_found") {
        navigate("/tasks");
        triggerRefresh();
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

  const selectResident = (id: number) => {
    sessionStorage.setItem(RESIDENT_STORAGE_KEY, String(id));
    setResidentId(id);
    if (role !== "resident") {
      navigate("/tasks");
      return;
    }
    openMenuButtonRef.current?.focus();
    setOpenRole(null);
  };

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
                const hasMenu = item.role !== "moderator";
                const isOpen = openRole === item.role;
                const accounts = isOrganizer ? organizers : residents;
                const switcherId = `${item.role}-switcher`;
                const badgeCount =
                  item.role === "moderator"
                    ? (stats?.pending_tasks ?? 0) + (stats?.escalated_submissions ?? 0)
                    : isOrganizer && !active
                    ? stats?.pending_organizer_submissions ?? 0
                    : 0;
                const button = (
                  <button
                    type="button"
                    ref={isOpen ? openMenuButtonRef : undefined}
                    aria-current={active ? "true" : undefined}
                    aria-expanded={hasMenu ? isOpen : undefined}
                    aria-controls={isOpen ? switcherId : undefined}
                    onClick={() => {
                      const nextRole = item.role;
                      if (nextRole !== "moderator") {
                        setOpenRole((open) => open === nextRole ? null : nextRole);
                      } else {
                        setOpenRole(null);
                        navigate("/moderator");
                      }
                    }}
                    className={`flex cursor-pointer items-center gap-1 rounded-lg px-1.5 py-1.5 text-xs font-semibold transition sm:gap-1.5 sm:px-3 sm:text-sm ${
                      active
                        ? "bg-[var(--kzn-green)] text-white shadow-sm"
                        : "text-slate-200 hover:bg-white/10"
                    }`}
                  >
                    <Icon aria-hidden="true" className="hidden h-4 w-4 sm:block" />
                    <span>{item.label}</span>
                    {hasMenu && <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 opacity-80" />}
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
                  <div key={item.role} ref={isOpen ? openMenuRef : undefined}>
                    {button}
                    {isOpen && (
                      <div
                        id={switcherId}
                        className="absolute left-0 top-full z-40 mt-2 w-72 max-w-full rounded-xl border border-[var(--kzn-border)] bg-white p-1.5 text-[var(--kzn-navy)] shadow-lg"
                      >
                        {accounts.length === 0 && (
                          <p className="px-3 py-2 text-sm text-slate-600">
                            {isOrganizer ? "Организации пока недоступны" : "Жители пока недоступны"}
                          </p>
                        )}
                        {accounts.map((account) => {
                          const selected = active && currentUser?.id === account.id;
                          const pendingReports = isOrganizer ? stats?.pending_organizer_submissions_by_organizer?.[account.id] ?? 0 : 0;
                          const subtitle = isOrganizer ? account.department : `${account.points_balance} б.`;
                          const rowClassName = `flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-[var(--kzn-bg)] ${
                            selected ? "bg-[var(--kzn-secondary-bg)]" : ""
                          }`;
                          const content = (
                            <>
                              <span className="min-w-0">
                                <span className="block text-sm font-semibold">{account.name}</span>
                                {subtitle && (
                                  <span className="mt-0.5 block text-xs text-slate-600">{subtitle}</span>
                                )}
                              </span>
                              <span className="flex shrink-0 items-center gap-2">
                                {pendingReports > 0 && (
                                  <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[11px] leading-none font-bold text-slate-950">
                                    <span className="sr-only">Отчётов на проверке: </span>
                                    {pendingReports}
                                  </span>
                                )}
                                {selected && <Check aria-hidden="true" className="h-4 w-4 text-[var(--kzn-blue)]" />}
                              </span>
                            </>
                          );
                          return isOrganizer ? (
                            <a key={account.id} href={`/organizer/${account.id}/tasks`} aria-current={selected ? "true" : undefined} className={rowClassName}>
                              {content}
                            </a>
                          ) : (
                            <button key={account.id} type="button" onClick={() => selectResident(account.id)} aria-current={selected ? "true" : undefined} className={rowClassName}>
                              {content}
                            </button>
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
            <div className="min-w-0 text-right">
              <div className="truncate text-xs font-semibold sm:text-sm">{accountName || "Демо-прототип"}</div>
              {role === "resident" && currentUser?.department && (
                <div className="hidden truncate text-xs text-slate-300 lg:block" title={currentUser.department}>
                  {currentUser.department}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleReset}
              disabled={resetting}
              title="Сбросить демо-данные к исходному состоянию"
              aria-label="Сбросить демо-данные"
              className="shrink-0 cursor-pointer rounded-lg border border-white/20 bg-white/5 p-2 text-slate-200 transition hover:bg-white/15 disabled:opacity-50"
            >
              <RotateCcw aria-hidden="true" className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
            </button>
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

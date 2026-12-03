import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, ShieldCheck, Smartphone, Briefcase, Check, ChevronDown } from "lucide-react";
import { api } from "./api/client";
import type { ModerationStats, Role, User } from "./types";
import { ResidentPage } from "./pages/ResidentPage";
import { OrganizerPage } from "./pages/OrganizerPage";
import { ModeratorPage } from "./pages/ModeratorPage";

const ROLE_META: { role: Role; label: string; subtitle: string; icon: typeof Smartphone }[] = [
  { role: "resident", label: "Житель", subtitle: "Мобильный кабинет", icon: Smartphone },
  { role: "organizer", label: "Организатор", subtitle: "Задания и отчёты", icon: Briefcase },
  { role: "moderator", label: "Модератор", subtitle: "Очередь и ИИ-контроль", icon: ShieldCheck },
];

export default function App() {
  const [role, setRole] = useState<Role>("resident");
  const [organizerId, setOrganizerId] = useState<number | null>(null);
  const [residentId, setResidentId] = useState<number | null>(null);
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

  const handleReset = async () => {
    setResetting(true);
    try {
      await api.resetDemo();
      triggerRefresh();
    } finally {
      setResetting(false);
    }
  };

  const organizers = users.filter((user) => user.role === "organizer");
  const residents = users.filter((user) => user.role === "resident");
  const organizer = organizers.find((user) => user.id === organizerId) ?? organizers[0];
  const resident = residents.find((user) => user.id === residentId) ?? residents[0];
  const currentUser = role === "organizer" ? organizer : role === "resident" ? resident : users.find((user) => user.role === role);
  const headerCaption = role === "organizer"
    ? currentUser?.department
    : role === "resident" && residents.length > 1
    ? currentUser?.department
    : [currentUser?.name, currentUser?.department].filter(Boolean).join(" · ");

  return (
    <div className="min-h-screen bg-[var(--kzn-bg)] text-[var(--kzn-text)]">
      {/* Top Bar in my.kzn.ru identity */}
      <header className="sticky top-0 z-30 border-b border-slate-800/40 bg-[var(--kzn-navy)] text-white shadow-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--kzn-green)] to-[var(--kzn-teal)] text-sm font-bold text-white shadow-sm">
              МК
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight">Город говорит спасибо</span>
                <span className="hidden rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-teal-200 sm:inline">
                  Моя Казань
                </span>
              </div>
              <div className="text-xs text-slate-300">
                {headerCaption || "Демо-прототип"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
                        setRole(item.role);
                      }
                    }}
                    className={`flex items-center gap-1 rounded-lg px-1.5 py-1.5 text-xs font-semibold transition sm:gap-1.5 sm:px-3 sm:text-sm ${
                      active
                        ? "bg-[var(--kzn-green)] text-white shadow-sm"
                        : "text-slate-200 hover:bg-white/10"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                    {isOrganizer && <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 opacity-80" />}
                    {badgeCount > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.2 text-[11px] font-bold ${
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
                            <button
                              key={organization.id}
                              type="button"
                              aria-current={selected ? "true" : undefined}
                              onClick={() => {
                                setOrganizerId(organization.id);
                                setRole("organizer");
                                setOrganizersOpen(false);
                                organizerButtonRef.current?.focus();
                              }}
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
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>

            {role === "resident" && residents.length > 1 && (
              <label className="flex items-center rounded-xl border border-white/20 bg-white/10 px-2.5 py-1.5">
                <span className="sr-only">Выбрать жителя</span>
                <select
                  aria-label="Выбрать жителя"
                  value={resident?.id ?? ""}
                  onChange={(event) => setResidentId(Number(event.target.value))}
                  className="max-w-48 bg-transparent text-xs font-medium text-white outline-none sm:text-sm"
                >
                  {residents.map((item) => (
                    <option key={item.id} value={item.id} className="text-slate-900">
                      {item.name} — {item.points_balance} б.
                    </option>
                  ))}
                </select>
              </label>
            )}

            <button
              type="button"
              onClick={handleReset}
              disabled={resetting}
              title="Сбросить демо-данные к исходному состоянию"
              className="flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/15 disabled:opacity-50"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Сброс демо</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {role === "resident" && resident && (
          <ResidentPage
            key={resident.id}
            residentId={resident.id}
            refreshTick={refreshTick}
            onDataChange={triggerRefresh}
          />
        )}
        {role === "organizer" && organizer && (
          <OrganizerPage key={organizer.id} organizer={organizer} refreshTick={refreshTick} onDataChange={triggerRefresh} />
        )}
        {role === "moderator" && <ModeratorPage refreshTick={refreshTick} onDataChange={triggerRefresh} />}
      </main>
    </div>
  );
}

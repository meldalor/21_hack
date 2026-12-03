import { useCallback, useEffect, useState } from "react";
import { RotateCcw, ShieldCheck, Smartphone, Briefcase } from "lucide-react";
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
  const [users, setUsers] = useState<User[]>([]);
  const [stats, setStats] = useState<ModerationStats | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [resetting, setResetting] = useState(false);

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

  const currentUser = users.find((u) => u.role === role);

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
                {currentUser ? `${currentUser.name} · ${currentUser.department ?? ""}` : "Демо-прототип"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <nav className="flex rounded-xl bg-white/10 p-1">
              {ROLE_META.map((item) => {
                const Icon = item.icon;
                const active = role === item.role;
                const badgeCount =
                  item.role === "moderator"
                    ? (stats?.pending_tasks ?? 0) + (stats?.escalated_submissions ?? 0)
                    : item.role === "organizer"
                    ? stats?.pending_organizer_submissions ?? 0
                    : 0;
                return (
                  <button
                    key={item.role}
                    type="button"
                    onClick={() => setRole(item.role)}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
                      active
                        ? "bg-[var(--kzn-green)] text-white shadow-sm"
                        : "text-slate-200 hover:bg-white/10"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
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
              })}
            </nav>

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
        {role === "resident" && <ResidentPage refreshTick={refreshTick} onDataChange={triggerRefresh} />}
        {role === "organizer" && <OrganizerPage refreshTick={refreshTick} onDataChange={triggerRefresh} />}
        {role === "moderator" && <ModeratorPage refreshTick={refreshTick} onDataChange={triggerRefresh} />}
      </main>
    </div>
  );
}

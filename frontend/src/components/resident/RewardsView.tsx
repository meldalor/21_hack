import { useEffect } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Award, History, ChevronRight } from "lucide-react";
import type { UserProfile } from "../../types";
import { formatKazanDateTime, formatPointsLabel } from "../../utils/taskFormat";

interface Props {
  profile: UserProfile | null;
  onOpenTask: (taskId: number) => void;
}

export function RewardsView({ profile, onOpenTask }: Props) {
  const balance = profile?.user.points_balance ?? 0;
  const transactions = profile?.transactions ?? [];
  const receivedRewards = profile?.rewards ?? [];

  useEffect(() => {
    if (receivedRewards.length && window.location.hash === "#received-rewards") {
      document.getElementById("received-rewards")?.scrollIntoView();
    }
  }, [receivedRewards.length]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-2xl font-semibold text-[var(--kzn-navy)]">Награды</h1>

      {/* Large balance card using Figma sys/banner/1 gradient */}
      <section
        className="rounded-2xl p-6 text-white shadow-[var(--kzn-shadow-m)]"
        style={{ background: "var(--kzn-banner-gradient)" }}
      >
        <div className="text-xs font-medium uppercase tracking-wide text-blue-100">
          Текущий баланс · {profile?.user.name ?? "Житель Казани"}
        </div>
        <div className="mt-2 text-3xl font-bold leading-tight sm:text-4xl">
          {formatPointsLabel(balance)}
        </div>
        <p className="mt-1.5 text-xs text-blue-100">
          Баллы начисляются автоматически после подтверждения выполненных городских заданий
        </p>
      </section>

      {/* Points history */}
      <section className="kzn-card p-5 space-y-3">
        <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--kzn-navy)]">
          <History className="h-4 w-4 text-[var(--kzn-blue)]" />
          <span>История баллов</span>
        </h2>

        {transactions.length === 0 ? (
          <div className="rounded-xl bg-[var(--kzn-bg)] p-6 text-center text-sm text-[var(--kzn-muted)]">
            Начислений пока нет
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {transactions.map((tx) => {
              const clickable = tx.task_id !== null;
              return (
                <li key={tx.id} className="py-1.5">
                  {clickable ? (
                    <button
                      type="button"
                      onClick={() => onOpenTask(tx.task_id!)}
                      className="group -mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-2 text-left text-sm transition hover:bg-[var(--kzn-cell-hover)]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="break-words font-medium text-[var(--kzn-navy)] group-hover:text-[var(--kzn-blue)]">
                          {tx.reason}
                        </div>
                        {tx.created_at && (
                          <div className="mt-0.5 text-xs text-[var(--kzn-muted)]">
                            {formatKazanDateTime(tx.created_at)}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={`rounded px-2 py-0.5 text-sm font-bold ${
                            tx.delta > 0
                              ? "bg-[var(--kzn-green-soft)] text-[var(--kzn-green)]"
                              : "bg-[#FFF4EF] text-[var(--kzn-danger)]"
                          }`}
                        >
                          {tx.delta > 0 ? `+${tx.delta}` : tx.delta}
                        </span>
                        <ChevronRight className="h-4 w-4 text-[var(--kzn-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--kzn-blue)]" />
                      </div>
                    </button>
                  ) : (
                    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
                      <div className="min-w-0">
                        <div className="break-words font-medium text-[var(--kzn-navy)]">{tx.reason}</div>
                        {tx.created_at && (
                          <div className="mt-0.5 text-xs text-[var(--kzn-muted)]">
                            {formatKazanDateTime(tx.created_at)}
                          </div>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded px-2 py-0.5 text-sm font-bold ${
                          tx.delta > 0
                            ? "bg-[var(--kzn-green-soft)] text-[var(--kzn-green)]"
                            : "bg-[#FFF4EF] text-[var(--kzn-danger)]"
                        }`}
                      >
                        {tx.delta > 0 ? `+${tx.delta}` : tx.delta}
                      </span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Previously received rewards (read-only list, shown only if resident has any) */}
      {receivedRewards.length > 0 && (
        <section id="received-rewards" className="scroll-mt-44 space-y-3 lg:scroll-mt-20">
          <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--kzn-navy)]">
            <Award className="h-5 w-5 text-[var(--kzn-green)]" />
            <span>Полученные награды ({receivedRewards.length})</span>
          </h2>

          <div className="space-y-3">
            {receivedRewards.map((ur) => (
              <div
                key={ur.id}
                className="kzn-card flex flex-col items-center justify-between gap-4 p-4 sm:flex-row"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-medium text-[var(--kzn-blue)]">{ur.partner_name}</div>
                  <div className="text-base font-semibold text-[var(--kzn-navy)]">{ur.title}</div>
                  <div className="inline-block rounded-lg bg-[var(--kzn-secondary-bg)] px-3 py-1 font-mono text-sm font-bold tracking-wider text-[var(--kzn-navy)]">
                    {ur.promo_code}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--kzn-border)] bg-white p-2">
                  <QRCodeSVG value={ur.qr_payload} size={96} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

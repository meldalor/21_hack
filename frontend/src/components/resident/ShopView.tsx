import { useEffect, useRef, useState } from "react";
import { Badge, Coffee, Gift, Image, Notebook, Ticket, Wallet } from "lucide-react";
import { api } from "../../api/client";
import type { Reward, UserReward } from "../../types";
import { formatPointsLabel } from "../../utils/taskFormat";

const REWARD_ICONS: Record<string, typeof Gift> = {
  badge: Badge,
  discount: Coffee,
  drinkware: Coffee,
  postcard: Image,
  stationery: Notebook,
  ticket: Ticket,
};

interface Catalog {
  rewards: Reward[];
  balance: number;
}

interface Props {
  residentId: number;
  refreshTick: number;
  onDataChange: () => void;
}

export function ShopView({ residentId, refreshTick, onDataChange }: Props) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<UserReward | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const selected = catalog?.rewards.find((reward) => reward.id === selectedId);
  const canRedeem = Boolean(selected && catalog && selected.stock > 0 && selected.cost_points <= catalog.balance);

  useEffect(() => {
    setReceipt(null);
    setSelectedId(null);
    setPurchaseError(null);
  }, [residentId, refreshTick]);

  useEffect(() => {
    let active = true;
    setLoadError(false);
    Promise.all([api.getRewards(), api.getProfile(residentId)])
      .then(([rewards, profile]) => {
        if (active) setCatalog({ rewards, balance: profile.user.points_balance });
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => { active = false; };
  }, [residentId, refreshTick, reload]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selectedId !== null && !dialog.open) dialog.showModal();
    if (selectedId === null && dialog.open) dialog.close();
  }, [selectedId]);

  const redeem = async () => {
    if (!selected || !canRedeem || busy) return;
    setBusy(true);
    setPurchaseError(null);
    try {
      const { user_reward, new_balance, remaining_stock } = await api.redeemReward(selected.id, residentId);
      setCatalog((current) => current && {
        balance: new_balance,
        rewards: current.rewards.map((reward) =>
          reward.id === selected.id ? { ...reward, stock: remaining_stock } : reward
        ),
      });
      setReceipt(user_reward);
      setSelectedId(null);
      onDataChange();
    } catch (error) {
      setPurchaseError(error instanceof Error ? error.message : "Не удалось обменять баллы.");
      setReload((count) => count + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--kzn-navy)] sm:text-3xl">Магазин</h1>
          <p className="mt-1 text-sm text-slate-600">Демонстрационные товары и промокоды</p>
        </div>
        {catalog && (
          <a
            href="/rewards"
            className="flex items-center gap-2 rounded-xl border border-[var(--kzn-border)] bg-white px-3 py-2 text-sm font-semibold text-[var(--kzn-navy)] hover:border-[var(--kzn-blue)]"
          >
            <Wallet aria-hidden="true" className="h-4 w-4 text-[var(--kzn-blue)]" />
            Баланс {formatPointsLabel(catalog.balance)}
          </a>
        )}
      </header>

      {receipt && (
        <section
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
        >
          <div className="space-y-1">
            <p className="font-semibold">{receipt.title}</p>
            <p>Промокод <code className="font-semibold">{receipt.promo_code}</code></p>
          </div>
          <a href="/rewards#received-rewards" className="font-semibold underline">Полученные награды</a>
        </section>
      )}

      {loadError && (
        <div role="alert" className="kzn-card flex flex-wrap items-center gap-3 p-4 text-sm">
          <p>Не удалось загрузить магазин.</p>
          <button type="button" onClick={() => setReload((count) => count + 1)} className="kzn-btn-secondary px-3 py-2">
            Повторить
          </button>
        </div>
      )}

      {!catalog && !loadError && <p role="status" className="text-sm text-slate-600">Загружаем товары…</p>}
      {catalog && catalog.rewards.length === 0 && <p className="text-sm text-slate-600">Товаров пока нет.</p>}

      {catalog && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {catalog.rewards.map((reward) => {
            const Icon = REWARD_ICONS[reward.category] ?? Gift;
            const inStock = reward.stock > 0;
            const affordable = reward.cost_points <= catalog.balance;
            const available = inStock && affordable;
            return (
              <article key={reward.id} className="kzn-card flex min-w-0 flex-col gap-3 p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="rounded-xl bg-[var(--kzn-secondary-bg)] p-2.5 text-[var(--kzn-blue)]">
                    <Icon aria-hidden="true" className="h-6 w-6" />
                  </div>
                  {inStock && <span className="text-xs text-slate-600">Осталось {reward.stock}</span>}
                </div>
                <div className="flex-1 space-y-1">
                  <h2 className="text-lg font-semibold leading-tight text-[var(--kzn-navy)]">{reward.title}</h2>
                  <p className="text-xs font-medium text-slate-600">{reward.partner_name}</p>
                  <p className="text-sm text-slate-700">{reward.description}</p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--kzn-border)] pt-3">
                  <p className="text-base font-bold text-[var(--kzn-navy)]">{formatPointsLabel(reward.cost_points)}</p>
                  <button
                    type="button"
                    disabled={!available}
                    onClick={() => {
                      setPurchaseError(null);
                      setSelectedId(reward.id);
                    }}
                    className={`px-3 py-2 text-sm ${
                      available ? "kzn-btn-primary" : "rounded-lg bg-[var(--kzn-bg)] font-semibold text-slate-600"
                    }`}
                  >
                    {inStock ? (affordable ? "Обменять" : "Не хватает баллов") : "Нет в наличии"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby="shop-confirm-title"
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) setSelectedId(null);
        }}
        className="kzn-card fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md space-y-4 p-5 backdrop:bg-slate-950/45 sm:p-6"
      >
        {selected && (
          <>
            <h2 id="shop-confirm-title" className="text-xl font-semibold text-[var(--kzn-navy)]">{selected.title}</h2>
            <p className="text-sm text-slate-700">Спишем {formatPointsLabel(selected.cost_points)} с баланса. Промокод сохранится в «Наградах».</p>
            {purchaseError && <p role="alert" className="text-sm text-red-700">{purchaseError}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setSelectedId(null)} className="kzn-btn-secondary px-3 py-2 text-sm">
                Отмена
              </button>
              <button type="button" disabled={!canRedeem || busy} onClick={redeem} className="kzn-btn-primary px-3 py-2 text-sm">
                {busy ? "Обмениваем…" : "Подтвердить обмен"}
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}

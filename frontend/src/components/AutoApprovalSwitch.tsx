import { useEffect, useId, useState } from "react";
import { api } from "../api/client";

interface Props {
  refreshTick: number;
  organizerId?: number;
}

export function AutoApprovalSwitch({ refreshTick, organizerId }: Props) {
  const titleId = useId();
  const descriptionId = useId();
  const thresholdId = useId();
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof api.getAutoApproval>> | null>(null);
  const [draftPercent, setDraftPercent] = useState("85");
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setSettings(null);
    setError("");
    setSavedNotice(false);
    api.getAutoApproval(organizerId, controller.signal).then((value) => {
      if (!controller.signal.aborted) {
        setSettings(value);
        setDraftPercent(String(Math.round(value.min_confidence * 100)));
      }
    }).catch(() => {
      if (!controller.signal.aborted) setError("Не удалось загрузить настройку.");
    });
    return () => controller.abort();
  }, [organizerId, refreshTick, retry]);

  const toggle = async () => {
    if (!settings || saving) return;
    setSaving(true);
    setError("");
    setSavedNotice(false);
    try {
      const updated = await api.setAutoApproval({ enabled: !settings.enabled }, organizerId);
      setSettings(updated);
      setDraftPercent(String(Math.round(updated.min_confidence * 100)));
    } catch {
      setError("Не удалось сохранить настройку. Попробуйте ещё раз.");
    } finally {
      setSaving(false);
    }
  };

  const savedPercent = settings ? Math.round(settings.min_confidence * 100) : null;
  const parsedPercent = draftPercent.trim() === "" ? NaN : Number(draftPercent);
  const isValidPercent = Number.isInteger(parsedPercent) && parsedPercent >= 0 && parsedPercent <= 100;
  const isDirty = savedPercent !== null && isValidPercent && parsedPercent !== savedPercent;
  const sliderValue = isValidPercent ? parsedPercent : (savedPercent ?? 85);

  const saveThreshold = async () => {
    if (!settings || saving || !isValidPercent || !isDirty) return;
    setSaving(true);
    setError("");
    setSavedNotice(false);
    try {
      const updated = await api.setAutoApproval({ min_confidence: parsedPercent / 100 }, organizerId);
      setSettings(updated);
      setDraftPercent(String(Math.round(updated.min_confidence * 100)));
      setSavedNotice(true);
    } catch {
      setError("Не удалось сохранить порог уверенности. Попробуйте ещё раз.");
    } finally {
      setSaving(false);
    }
  };

  const forReports = organizerId !== undefined;
  const title = forReports ? "Автоподтверждение отчётов" : "Автоопубликация заявок";
  const enabled = settings?.enabled ?? false;
  const outcome = forReports ? "Отчёты без фото может подтвердить ИИ" : "Заявки могут публиковаться автоматически";

  return (
    <div className="rounded-xl border border-[var(--kzn-border)] bg-white px-4 py-3.5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p id={titleId} className="text-sm font-bold text-[var(--kzn-navy)]">{title}</p>
          <p id={descriptionId} className="mt-1 text-sm text-slate-600">
            {settings
              ? enabled
                ? `${outcome}, если все проверки пройдены и уверенность модели от ${savedPercent}%.`
                : "ИИ даёт рекомендации. Решение принимает сотрудник."
              : error ? "Состояние переключателя недоступно." : "Загрузка настройки…"}
          </p>
          {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
          {error && !settings && (
            <button type="button" className="mt-1 cursor-pointer text-xs font-semibold text-[var(--kzn-blue)] underline" onClick={() => setRetry((value) => value + 1)}>
              Повторить загрузку
            </button>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          disabled={!settings || saving}
          onClick={toggle}
          className={`mt-0.5 flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full p-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--kzn-blue)] disabled:cursor-default disabled:opacity-50 ${enabled ? "bg-[var(--kzn-blue)]" : "bg-slate-400"}`}
        >
          <span aria-hidden="true" className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none ${enabled ? "translate-x-5" : ""}`} />
        </button>
      </div>

      {settings && enabled && (
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
          <label htmlFor={thresholdId} className="text-xs font-semibold text-[var(--kzn-navy)]">
            Порог уверенности ИИ
          </label>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            aria-label="Порог уверенности ИИ в процентах"
            value={sliderValue}
            disabled={saving}
            onChange={(e) => {
              setDraftPercent(e.target.value);
              setSavedNotice(false);
              setError("");
            }}
            className="h-2 min-w-32 flex-1 cursor-pointer accent-[var(--kzn-blue)] disabled:cursor-default disabled:opacity-50"
          />
          <div className="flex items-center gap-1.5">
            <input
              id={thresholdId}
              type="number"
              min={0}
              max={100}
              step={1}
              value={draftPercent}
              disabled={saving}
              onChange={(e) => {
                setDraftPercent(e.target.value);
                setSavedNotice(false);
                setError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void saveThreshold();
                }
              }}
              className={`w-16 rounded-lg border px-2 py-1 text-right text-xs font-semibold text-slate-900 focus:outline-none ${
                isValidPercent
                  ? "border-slate-300 focus:border-[var(--kzn-blue)]"
                  : "border-red-400 focus:border-red-500"
              }`}
            />
            <span className="text-xs font-semibold text-slate-600">%</span>
            <button
              type="button"
              disabled={saving || !isDirty}
              onClick={() => void saveThreshold()}
              className="ml-1 cursor-pointer rounded-lg bg-[var(--kzn-blue)] px-3 py-1.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:cursor-default disabled:bg-slate-200 disabled:text-slate-500"
            >
              {saving ? "Сохранение…" : "Сохранить"}
            </button>
          </div>
          {!isValidPercent && (
            <span className="text-xs text-red-700">Введите целое число от 0 до 100</span>
          )}
          {savedNotice && !isDirty && (
            <span role="status" className="text-xs font-medium text-[var(--kzn-green)]">
              Порог сохранён ({savedPercent}%)
            </span>
          )}
        </div>
      )}
    </div>
  );
}

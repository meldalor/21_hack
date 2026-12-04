import { useEffect, useId, useState } from "react";
import { api } from "../api/client";

interface Props {
  refreshTick: number;
  organizerId?: number;
}

export function AutoApprovalSwitch({ refreshTick, organizerId }: Props) {
  const titleId = useId();
  const descriptionId = useId();
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof api.getAutoApproval>> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setSettings(null);
    setError("");
    api.getAutoApproval(organizerId, controller.signal).then((value) => {
      if (!controller.signal.aborted) setSettings(value);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Не удалось загрузить настройку.");
    });
    return () => controller.abort();
  }, [organizerId, refreshTick, retry]);

  const toggle = async () => {
    if (!settings || saving) return;
    setSaving(true);
    setError("");
    try {
      setSettings(await api.setAutoApproval(!settings.enabled, organizerId));
    } catch {
      setError("Не удалось сохранить настройку. Попробуйте ещё раз.");
    } finally {
      setSaving(false);
    }
  };

  const forReports = organizerId !== undefined;
  const title = forReports ? "Автоподтверждение отчётов" : "Автоопубликация заявок";
  const percent = settings ? Math.round(settings.min_confidence * 100) : null;
  const enabled = settings?.enabled ?? false;
  const outcome = forReports ? "Отчёты без фото может подтвердить ИИ" : "Заявки могут публиковаться автоматически";

  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-[var(--kzn-border)] bg-white px-4 py-3.5">
      <div>
        <p id={titleId} className="text-sm font-bold text-[var(--kzn-navy)]">{title}</p>
        <p id={descriptionId} className="mt-1 text-sm text-slate-600">
          {settings
            ? enabled
              ? `${outcome}, если все проверки пройдены и уверенность модели от ${percent}%.`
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
  );
}

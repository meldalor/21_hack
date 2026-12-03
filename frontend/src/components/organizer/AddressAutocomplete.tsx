import { useEffect, useRef, useState } from "react";
import { CheckCircle2, MapPin, AlertTriangle } from "lucide-react";
import { api } from "../../api/client";
import type { AddressSuggestResponse, AddressSuggestion } from "../../types";

interface Props {
  inputId: string;
  value: string;
  normalizedAddress: string | null;
  verifiedSource: "demo_directory" | "external" | null;
  error?: string;
  onChange: (next: {
    raw: string;
    normalized: string | null;
    source: "demo_directory" | "external" | null;
  }) => void;
}

export function AddressAutocomplete({
  inputId,
  value,
  normalizedAddress,
  verifiedSource,
  error,
  onChange,
}: Props) {
  const [result, setResult] = useState<AddressSuggestResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lookupStatus, setLookupStatus] = useState<"idle" | "ok" | "not_found" | "unavailable">("idle");
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    const trimmed = value.trim();
    if (!open || (trimmed.length > 0 && trimmed.length < 3) || normalizedAddress === trimmed) return;
    const controller = new AbortController();
    setResult(null);
    setLoading(true);
    setLookupStatus("idle");
    const timer = setTimeout(async () => {
      try {
        const res = await api.suggestAddresses(trimmed, controller.signal);
        if (!controller.signal.aborted) {
          setResult(res);
          setLookupStatus(trimmed && res.items.length === 0 ? "not_found" : "ok");
        }
      } catch {
        if (!controller.signal.aborted) {
          setLookupStatus("unavailable");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, open, normalizedAddress]);

  const handleSelect = (item: AddressSuggestion) => {
    onChange({
      raw: item.normalized_address,
      normalized: item.normalized_address,
      source: result?.source ?? null,
    });
    setLookupStatus("ok");
    setOpen(false);
  };

  const isConfirmed = Boolean(normalizedAddress && verifiedSource && value.trim() === normalizedAddress);
  const suggestions = result?.items ?? [];

  return (
    <div ref={wrapperRef} className="relative">
      <div className="relative">
        <MapPin className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          id={inputId}
          type="text"
          autoComplete="off"
          maxLength={300}
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setOpen(true);
            setResult(null);
            setLoading(false);
            setLookupStatus("idle");
            onChange({
              raw: e.target.value,
              normalized: null,
              source: null,
            });
          }}
          placeholder="Начните вводить улицу, парк или станцию метро Казани..."
          className={`w-full rounded-xl border py-2 pl-9 pr-3 text-sm focus:outline-none ${
            error
              ? "border-red-400 focus:border-red-500"
              : isConfirmed
              ? "border-emerald-400 focus:border-[var(--kzn-green)]"
              : "border-slate-300 focus:border-[var(--kzn-blue)]"
          }`}
        />
      </div>

      {/* Status badges */}
      {isConfirmed && (
        <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 border border-emerald-200">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--kzn-green)]" />
          <span>{verifiedSource === "external" ? "Проверено по 2ГИС" : "Подтверждено по демосправочнику"}</span>
        </div>
      )}

      {!isConfirmed && lookupStatus === "unavailable" && !error && (
        <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Справочник временно недоступен</span>
        </div>
      )}

      {error && <div className="mt-1 text-xs font-medium text-red-600">{error}</div>}

      {/* Dropdown suggestions */}
      {open && !isConfirmed && (loading || suggestions.length > 0 || lookupStatus === "not_found") && (
        <div className="absolute left-0 right-0 z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
          {loading && <div className="px-3 py-2 text-xs text-slate-500">Поиск по справочнику Казани...</div>}
          {!loading && lookupStatus === "not_found" && (
            <div className="px-3 py-2.5 text-xs text-slate-600">
              Место не найдено. Уточните название или добавьте номер дома.
            </div>
          )}
          {!loading &&
            suggestions.map((item) => (
              <button
                key={item.normalized_address}
                type="button"
                onClick={() => handleSelect(item)}
                className="flex w-full flex-col items-start border-b border-slate-100 px-3 py-2 text-left text-xs transition last:border-b-0 hover:bg-blue-50/70"
              >
                <span className="font-semibold text-slate-900">{item.label}</span>
                <span className="text-slate-500">
                  {item.normalized_address}{item.district ? ` · ${item.district}` : ""}
                </span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

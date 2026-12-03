import { useEffect, useRef, useState } from "react";
import { CheckCircle2, MapPin, AlertTriangle } from "lucide-react";
import { ApiError, api } from "../../api/client";
import type { AddressSuggestion } from "../../types";

interface Props {
  value: string;
  normalizedAddress: string | null;
  verifiedSource: "demo_directory" | "external" | null;
  error?: string;
  onChange: (next: {
    raw: string;
    normalized: string | null;
    source: "demo_directory" | "external" | null;
    directoryUnavailable: boolean;
  }) => void;
}

export function AddressAutocomplete({
  value,
  normalizedAddress,
  verifiedSource,
  error,
  onChange,
}: Props) {
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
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
    if (!open && !trimmed) return;

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.suggestAddresses(trimmed);
        setSuggestions(res.items);
        if (trimmed && res.items.length === 0) {
          setLookupStatus("not_found");
        } else {
          setLookupStatus("ok");
        }
      } catch (err) {
        setSuggestions([]);
        if (err instanceof ApiError && err.status === 503) {
          setLookupStatus("unavailable");
        } else {
          setLookupStatus("unavailable");
        }
        onChange({
          raw: value,
          normalized: null,
          source: null,
          directoryUnavailable: true,
        });
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, open]);

  const handleSelect = (item: AddressSuggestion) => {
    onChange({
      raw: item.normalized_address,
      normalized: item.normalized_address,
      source: "demo_directory",
      directoryUnavailable: false,
    });
    setLookupStatus("ok");
    setOpen(false);
  };

  const isConfirmedDemo = Boolean(normalizedAddress && verifiedSource === "demo_directory" && value.trim() === normalizedAddress);

  return (
    <div ref={wrapperRef} className="relative">
      <div className="relative">
        <MapPin className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setOpen(true);
            setLookupStatus("idle");
            onChange({
              raw: e.target.value,
              normalized: null,
              source: null,
              directoryUnavailable: false,
            });
          }}
          placeholder="Начните вводить улицу, парк или станцию метро Казани..."
          className={`w-full rounded-xl border py-2 pl-9 pr-3 text-sm focus:outline-none ${
            error
              ? "border-red-400 focus:border-red-500"
              : isConfirmedDemo
              ? "border-emerald-400 focus:border-[var(--kzn-green)]"
              : "border-slate-300 focus:border-[var(--kzn-blue)]"
          }`}
        />
      </div>

      {/* Status badges */}
      {isConfirmedDemo && (
        <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 border border-emerald-200">
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--kzn-green)]" />
          <span>Подтверждено по демосправочнику</span>
        </div>
      )}

      {!isConfirmedDemo && lookupStatus === "unavailable" && (
        <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Справочник временно недоступен</span>
        </div>
      )}

      {!isConfirmedDemo && lookupStatus === "not_found" && value.trim().length > 0 && !error && (
        <div className="mt-1.5 text-xs font-medium text-red-600">Адрес не найден</div>
      )}

      {error && <div className="mt-1 text-xs font-medium text-red-600">{error}</div>}

      {/* Dropdown suggestions */}
      {open && (loading || suggestions.length > 0 || lookupStatus === "not_found" || lookupStatus === "unavailable") && (
        <div className="absolute left-0 right-0 z-30 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
          {loading && <div className="px-3 py-2 text-xs text-slate-500">Поиск по справочнику Казани...</div>}
          {!loading && lookupStatus === "unavailable" && (
            <div className="px-3 py-2.5 text-xs font-medium text-amber-700">
              Справочник временно недоступен. Попробуйте повторить позже.
            </div>
          )}
          {!loading && lookupStatus === "not_found" && (
            <div className="px-3 py-2.5 text-xs text-slate-600">
              Адрес не найден в справочнике. Выберите ближайший объект из подсказок.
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
                  {item.normalized_address} · {item.district} р-н
                </span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

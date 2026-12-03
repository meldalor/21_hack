import { useEffect, useRef, useState } from "react";
import { load as load2GisMapGL } from "@2gis/mapgl";
import { MapPinOff, MapPin, X, ArrowRight } from "lucide-react";
import type { Task } from "../../types";
import { formatPointsLabel } from "../../utils/taskFormat";

interface Props {
  tasks: Task[];
  heightClass?: string;
  onOpenTask?: (taskId: number) => void;
  interactivePopup?: boolean;
}

const KAZAN_CENTER: [number, number] = [49.1221, 55.7887];

interface SelectedPin {
  task: Task;
  label: string;
}

function buildMarkerSvgDataUrl(points: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="52" height="44" viewBox="0 0 52 44">
    <rect x="2" y="2" width="48" height="30" rx="15" fill="#2863D8" stroke="#FFFFFF" stroke-width="2.5"/>
    <polygon points="21,31 31,31 26,41" fill="#2863D8"/>
    <text x="26" y="21" text-anchor="middle" fill="#FFFFFF" font-family="Golos Text, Arial, sans-serif" font-size="12" font-weight="700">+${points}</text>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

type MapGLInstance = InstanceType<Awaited<ReturnType<typeof load2GisMapGL>>["Map"]>;

export function KazanMap({
  tasks,
  heightClass = "h-[240px] lg:h-[520px]",
  onOpenTask,
  interactivePopup = true,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapGLInstance | null>(null);
  const markersRef = useRef<{ destroy: () => void }[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  const [selectedPin, setSelectedPin] = useState<SelectedPin | null>(null);

  const apiKey = (
    import.meta.env.VITE_DGIS_API_KEY ||
    import.meta.env.VITE_2GIS_API_KEY ||
    ""
  ).trim();

  // Initialize 2GIS MapGL instance once
  useEffect(() => {
    if (!apiKey) {
      setStatus("unavailable");
      return;
    }

    let cancelled = false;
    let mapInstance: MapGLInstance | null = null;

    const timeout = window.setTimeout(() => {
      if (!cancelled && !mapRef.current) {
        setStatus("unavailable");
      }
    }, 7000);

    load2GisMapGL()
      .then((mapglAPI) => {
        if (cancelled || !containerRef.current) return;
        mapInstance = new mapglAPI.Map(containerRef.current, {
          center: KAZAN_CENTER,
          zoom: 12,
          key: apiKey,
        });
        mapInstance.on("click", () => {
          setSelectedPin(null);
        });
        mapRef.current = mapInstance;
        window.clearTimeout(timeout);
        setStatus("ready");
      })
      .catch(() => {
        window.clearTimeout(timeout);
        if (!cancelled) {
          setStatus("unavailable");
        }
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      markersRef.current.forEach((m) => {
        try {
          m.destroy();
        } catch {
          // ignore
        }
      });
      markersRef.current = [];
      if (mapInstance) {
        try {
          mapInstance.destroy();
        } catch {
          // ignore
        }
      }
      mapRef.current = null;
    };
  }, [apiKey]);

  // Sync markers whenever filtered tasks change
  useEffect(() => {
    if (status !== "ready" || !mapRef.current) return;
    let active = true;

    load2GisMapGL()
      .then((mapglAPI) => {
        if (!active || !mapRef.current) return;
        const map = mapRef.current;

        markersRef.current.forEach((m) => {
          try {
            m.destroy();
          } catch {
            // ignore
          }
        });
        markersRef.current = [];
        setSelectedPin(null);

        const allCoords: [number, number][] = [];

        tasks.forEach((task) => {
          (task.coordinates || []).forEach((coord) => {
            if (!Number.isFinite(coord.lat) || !Number.isFinite(coord.lng)) return;
            const pair: [number, number] = [coord.lng, coord.lat];
            allCoords.push(pair);

            const marker = new mapglAPI.Marker(map, {
              coordinates: pair,
              icon: buildMarkerSvgDataUrl(task.points),
              size: [52, 44],
              anchor: [26, 41],
            });

            if (interactivePopup) {
              marker.on("click", () => {
                setSelectedPin({ task, label: coord.label || task.address_normalized || task.title });
              });
            }
            markersRef.current.push(marker);
          });
        });

        if (allCoords.length === 1) {
          map.setCenter(allCoords[0]);
          map.setZoom(14);
        } else if (allCoords.length > 1) {
          let [west, south] = allCoords[0];
          let [east, north] = allCoords[0];
          for (const [lng, lat] of allCoords) {
            west = Math.min(west, lng);
            east = Math.max(east, lng);
            south = Math.min(south, lat);
            north = Math.max(north, lat);
          }
          if (west === east && south === north) {
            map.setCenter(allCoords[0]);
            map.setZoom(14);
          } else {
            map.fitBounds(
              { southWest: [west, south], northEast: [east, north] },
              { padding: { top: 48, bottom: 32, left: 32, right: 32 }, maxZoom: 15 },
            );
          }
        } else {
          map.setCenter(KAZAN_CENTER);
          map.setZoom(12);
        }
      })
      .catch(() => {
        if (active) setStatus("unavailable");
      });

    return () => {
      active = false;
    };
  }, [tasks, status, interactivePopup]);

  const markerCount = tasks.reduce((sum, t) => sum + (t.coordinates?.length ?? 0), 0);

  if (status === "unavailable") {
    return (
      <div
        className={`relative flex ${heightClass} w-full flex-col items-center justify-center rounded-2xl border border-[var(--kzn-border)] bg-[var(--kzn-surface)] p-5 text-center shadow-[var(--kzn-shadow-m)]`}
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--kzn-secondary-bg)] text-[var(--kzn-blue)]">
          <MapPinOff className="h-5 w-5" />
        </div>
        <div className="mt-2.5 text-sm font-semibold text-[var(--kzn-navy)]">
          Карта временно недоступна
        </div>
        <p className="mt-1 max-w-xs text-xs text-[var(--kzn-muted)]">
          Вы можете выбрать задание из списка и открыть его карточку — фильтры и все действия работают в обычном режиме.
        </p>
        {markerCount > 0 && (
          <div className="mt-3 inline-flex items-center gap-1 rounded bg-[var(--kzn-label-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--kzn-navy)]">
            <MapPin className="h-3 w-3 text-[var(--kzn-blue)]" />
            Точек на карте Казани: {markerCount}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`relative ${heightClass} w-full overflow-hidden rounded-2xl border border-[var(--kzn-border)] bg-[var(--kzn-secondary-bg)] shadow-[var(--kzn-shadow-m)]`}
    >
      <div ref={containerRef} className="h-full w-full" />

      {status === "loading" && (
        <div className="absolute inset-0 flex items-center justify-center bg-[var(--kzn-bg)]/80 text-xs font-medium text-[var(--kzn-muted)]">
          Загружаем карту Казани (2ГИС)...
        </div>
      )}

      {/* Compact card on marker click */}
      {selectedPin && (
        <div className="absolute bottom-3 left-3 right-3 z-20 rounded-xl border border-[var(--kzn-border)] bg-white p-3.5 shadow-[var(--kzn-shadow-l)]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5">
                <span className="rounded bg-[var(--kzn-green-soft)] px-2 py-0.5 text-xs font-bold text-[var(--kzn-green)]">
                  +{formatPointsLabel(selectedPin.task.points)}
                </span>
              </div>
              <h4 className="mt-1 truncate text-sm font-bold text-[var(--kzn-navy)]">
                {selectedPin.task.title}
              </h4>
              <p className="mt-0.5 truncate text-xs text-[var(--kzn-muted)]">{selectedPin.label}</p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedPin(null)}
              aria-label="Закрыть карточку метки"
              className="rounded-lg p-1 text-[var(--kzn-muted)] hover:bg-[var(--kzn-cell-hover)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {onOpenTask && (
            <button
              type="button"
              onClick={() => onOpenTask(selectedPin.task.id)}
              className="kzn-btn-primary mt-3 flex w-full items-center justify-center gap-1.5 py-2 text-xs"
            >
              <span>Открыть задание</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

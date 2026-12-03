import type { Task } from "../types";

export function formatKazanDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return iso;
  const [, year, month, day, hour, minute] = match;
  return `${day}.${month}.${year}, ${hour}:${minute}`;
}

export function splitIsoToDateAndTime(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const match = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (!match) return { date: iso.slice(0, 10), time: "" };
  return { date: match[1], time: match[2] };
}

export function buildKazanIso(datePart: string, timePart: string): string {
  return `${datePart}T${timePart}+03:00`;
}

export function isValidCalendarDate(dateStr: string): boolean {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function isValidTime(timeStr: string): boolean {
  const m = timeStr.match(/^(\d{2}):(\d{2})$/);
  if (!m) return false;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h >= 0 && h <= 23 && min >= 0 && min <= 59;
}

export function formatLocationSummary(task: Task): string {
  if (task.location_type === "online") {
    return "Онлайн";
  }
  if (task.location_type === "multi") {
    return task.location_zone || "В нескольких местах";
  }
  return task.address_normalized || task.address_raw || "По конкретному адресу";
}

export function formatScheduleSummary(task: Task): string {
  if (task.schedule_mode === "fixed" && task.event_start_at) {
    const start = formatKazanDateTime(task.event_start_at);
    if (task.event_end_at) {
      const s = splitIsoToDateAndTime(task.event_start_at);
      const e = splitIsoToDateAndTime(task.event_end_at);
      if (s.date === e.date) {
        return `${start}–${e.time} (Казань, UTC+3)`;
      }
      return `${start} — ${formatKazanDateTime(task.event_end_at)} (Казань, UTC+3)`;
    }
    return `Начало: ${start} (Казань, UTC+3)`;
  }
  return "В любое время до дедлайна";
}

export function formatDuration(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null;
  if (minutes < 60) return `~${minutes} мин.`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `~${hours} ч.` : `~${hours} ч. ${rem} мин.`;
}

export function formatVerificationMode(mode: string): string {
  switch (mode) {
    case "manual":
      return "Текстовый отчёт (проверка организатором + ИИ)";
    case "ai_assist":
      return "Текстовый отчёт (ИИ-агент + эскалация спорных)";
    case "poll":
      return "Встроенный мини-опрос (автоподтверждение)";
    case "code":
      return "Одноразовый офлайн-код (автоподтверждение)";
    default:
      return mode;
  }
}

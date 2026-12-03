export const MIN_TASK_TITLE_LENGTH = 5;
export const MIN_TASK_DESCRIPTION_LENGTH = 15;
export const MIN_TASK_STEPS_LENGTH = 10;
export const MIN_CRITERION_LENGTH = 5;
export const MIN_POLL_QUESTION_LENGTH = 3;
export const MIN_OFFLINE_CODE_LENGTH = 3;
export const MIN_REPORT_LENGTH = 20;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB

export const LOW_EFFORT_PATTERNS = new Set([
  "ок",
  "окей",
  "сделал",
  "выполнил",
  "готово",
  "был",
  "участвовал",
  "тест",
  "123",
  "да",
  "+",
]);

export const SPAM_KEYWORDS = [
  "казино",
  "крипто",
  "ставк",
  "кредит без",
  "купите прямо сейчас",
  "паспорт",
  "снилс",
];

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const PHONE_RE = /(?<!\d)(?:\+7|8)[\s\-()]*(?:\d[\s\-()]*){10}(?!\d)/;
const SNILS_RE = /\b\d{3}-\d{3}-\d{3}\s\d{2}\b/;
const PASSPORT_RE = /\b\d{4}\s+\d{6}\b/;

export function findProhibitedContent(text: string | null | undefined): string | null {
  const raw = (text ?? "").trim();
  if (!raw) return null;
  const lowered = raw.toLowerCase();
  const foundSpam = SPAM_KEYWORDS.filter((kw) => lowered.includes(kw));
  if (foundSpam.length > 0) {
    return `Обнаружены недопустимые слова или запрос ПДн: ${foundSpam.join(", ")}.`;
  }
  if (EMAIL_RE.test(raw) || PHONE_RE.test(raw) || SNILS_RE.test(raw) || PASSPORT_RE.test(raw)) {
    return "Не указывайте персональные данные (телефон, e-mail, паспорт, СНИЛС).";
  }
  return null;
}

export function validateReportText(text: string): string | null {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (cleaned.length < MIN_REPORT_LENGTH || LOW_EFFORT_PATTERNS.has(cleaned.toLowerCase())) {
    return `Опишите результат подробнее (минимум ${MIN_REPORT_LENGTH} осмысленных символов).`;
  }
  const compact = cleaned.toLowerCase().replace(/\s+/g, "");
  if (new Set(compact).size < 3) {
    return "Отчёт выглядит формальным — опишите, что именно вы сделали по критериям задания.";
  }
  return findProhibitedContent(cleaned);
}

export function validatePhotoFile(file: File): string | null {
  if (file.size === 0) {
    return "Прикреплённый файл изображения пуст.";
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return "Размер фотографии не должен превышать 10 МБ.";
  }
  const validMime = file.type.startsWith("image/");
  const validExt = /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name);
  if (!validMime && !validExt) {
    return "Допустимы только файлы изображений (JPEG, PNG, WebP, GIF).";
  }
  return null;
}

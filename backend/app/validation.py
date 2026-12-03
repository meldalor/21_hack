import re

MIN_TASK_TITLE_LENGTH = 5
MIN_TASK_DESCRIPTION_LENGTH = 15
MIN_TASK_STEPS_LENGTH = 10
MIN_CRITERION_LENGTH = 5
MIN_POLL_QUESTION_LENGTH = 3
MIN_OFFLINE_CODE_LENGTH = 3
MIN_REPORT_LENGTH = 20
MAX_PHOTO_BYTES = 10 * 1024 * 1024  # 10 MB

ALLOWED_PHOTO_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".heif"}

LOW_EFFORT_PATTERNS = {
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
}

SPAM_KEYWORDS = (
    "казино",
    "крипто",
    "ставк",
    "кредит без",
    "купите прямо сейчас",
    "паспорт",
    "снилс",
)

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PHONE_RE = re.compile(r"(?<!\d)(?:\+7|8)[\s\-()]*(?:\d[\s\-()]*){10}(?!\d)")
SNILS_RE = re.compile(r"\b\d{3}-\d{3}-\d{3}\s\d{2}\b")
PASSPORT_RE = re.compile(r"\b\d{4}\s+\d{6}\b")


def find_prohibited_content(text: str | None) -> str | None:
    raw = (text or "").strip()
    if not raw:
        return None
    lowered = raw.lower()
    found_spam = [kw for kw in SPAM_KEYWORDS if kw in lowered]
    if found_spam:
        return f"Обнаружены недопустимые слова или запрос ПДн: {', '.join(found_spam)}."
    if EMAIL_RE.search(raw) or PHONE_RE.search(raw) or SNILS_RE.search(raw) or PASSPORT_RE.search(raw):
        return "Не указывайте персональные данные (телефон, e-mail, паспорт, СНИЛС)."
    return None


def validate_report_text_value(text: str | None) -> str | None:
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if len(cleaned) < MIN_REPORT_LENGTH or cleaned.lower() in LOW_EFFORT_PATTERNS:
        return f"Опишите результат подробнее (минимум {MIN_REPORT_LENGTH} осмысленных символов)."
    compact = re.sub(r"\s+", "", cleaned.lower())
    if len(set(compact)) < 3:
        return "Отчёт выглядит формальным — опишите, что именно вы сделали по критериям задания."
    prohibited = find_prohibited_content(cleaned)
    if prohibited:
        return prohibited
    return None

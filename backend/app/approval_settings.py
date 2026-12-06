import math

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import PlatformSetting

AUTO_APPROVAL_CONFIDENCE = 0.85
MIN_AUTO_APPROVAL_CONFIDENCE = 0.0
MAX_AUTO_APPROVAL_CONFIDENCE = 1.0
TASK_AUTO_APPROVAL = "auto_approval.tasks"


def report_auto_approval_key(organizer_id: int) -> str:
    return f"auto_approval.reports.{organizer_id}"


def confidence_setting_key(key: str) -> str:
    return f"{key}.min_confidence"


def auto_approval_enabled(db: Session, key: str) -> bool:
    setting = db.get(PlatformSetting, key)
    return setting is None or setting.value == "true"


def auto_approval_confidence(db: Session, key: str) -> float:
    setting = db.get(PlatformSetting, confidence_setting_key(key))
    if setting is None:
        return AUTO_APPROVAL_CONFIDENCE
    try:
        value = float(setting.value)
    except (TypeError, ValueError):
        return AUTO_APPROVAL_CONFIDENCE
    if not math.isfinite(value) or value < MIN_AUTO_APPROVAL_CONFIDENCE or value > MAX_AUTO_APPROVAL_CONFIDENCE:
        return AUTO_APPROVAL_CONFIDENCE
    return value


def get_auto_approval_settings(db: Session, key: str) -> dict[str, bool | float]:
    return {
        "enabled": auto_approval_enabled(db, key),
        "min_confidence": auto_approval_confidence(db, key),
    }


def _save_setting(db: Session, key: str, value: str) -> None:
    setting = db.get(PlatformSetting, key)
    if setting is None:
        db.add(PlatformSetting(key=key, value=value))
        try:
            db.commit()
        except IntegrityError:
            # Another request may have created the setting since we read it.
            db.rollback()
            setting = db.get(PlatformSetting, key)
            if setting is None:
                raise
        else:
            return
    setting.value = value
    db.commit()


def save_auto_approval(db: Session, key: str, enabled: bool) -> None:
    _save_setting(db, key, "true" if enabled else "false")


def save_auto_approval_confidence(db: Session, key: str, min_confidence: float) -> float:
    normalized = round(float(min_confidence), 4)
    if (
        not math.isfinite(normalized)
        or normalized < MIN_AUTO_APPROVAL_CONFIDENCE
        or normalized > MAX_AUTO_APPROVAL_CONFIDENCE
    ):
        raise ValueError("min_confidence must be between 0.0 and 1.0")
    _save_setting(db, confidence_setting_key(key), f"{normalized:g}")
    return normalized

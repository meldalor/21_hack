from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import PlatformSetting

AUTO_APPROVAL_CONFIDENCE = 0.85
TASK_AUTO_APPROVAL = "auto_approval.tasks"


def report_auto_approval_key(organizer_id: int) -> str:
    return f"auto_approval.reports.{organizer_id}"


def auto_approval_enabled(db: Session, key: str) -> bool:
    setting = db.get(PlatformSetting, key)
    return setting is None or setting.value == "true"


def save_auto_approval(db: Session, key: str, enabled: bool) -> None:
    value = "true" if enabled else "false"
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

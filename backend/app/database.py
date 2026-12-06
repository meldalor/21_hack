import os
from pathlib import Path
from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BASE_DIR / "app.db"
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{DEFAULT_DB_PATH.as_posix()}")

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

_TASK_MIGRATION_COLUMNS: dict[str, str] = {
    "location_type": "VARCHAR(16) NOT NULL DEFAULT 'online'",
    "address_raw": "VARCHAR(300)",
    "address_normalized": "VARCHAR(300)",
    "address_verified_source": "VARCHAR(32)",
    "location_zone": "TEXT",
    "coordinates_json": "TEXT",
    "schedule_mode": "VARCHAR(16) NOT NULL DEFAULT 'flexible'",
    "event_start_at": "VARCHAR(32)",
    "event_end_at": "VARCHAR(32)",
    "report_deadline_at": "VARCHAR(32)",
    "duration_minutes": "INTEGER",
    "max_participants": "INTEGER",
    "steps_instructions": "TEXT NOT NULL DEFAULT ''",
    "training_material": "TEXT",
    "criteria_json": "TEXT",
    "photo_requirement_note": "TEXT",
    "participant_note": "TEXT",
    "auto_moderated": "BOOLEAN NOT NULL DEFAULT 0",
}


_SUBMISSION_MIGRATION_COLUMNS: dict[str, str] = {
    "photo_phash": "VARCHAR(16)",
}


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _ensure_sqlite_columns() -> None:
    if not DATABASE_URL.startswith("sqlite"):
        return
    with engine.begin() as conn:
        for table_name, columns in (
            ("tasks", _TASK_MIGRATION_COLUMNS),
            ("submissions", _SUBMISSION_MIGRATION_COLUMNS),
        ):
            rows = conn.execute(text(f"PRAGMA table_info({table_name})")).fetchall()
            existing = {row[1] for row in rows}
            for col_name, col_ddl in columns.items():
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_ddl}"))


def init_db() -> None:
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
    _ensure_sqlite_columns()

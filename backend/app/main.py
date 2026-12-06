import csv
import hashlib
import io
import json
import math
import os
import re
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StrictBool, StrictInt, field_validator
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.addresses import (
    AddressDirectoryUnavailableError,
    suggest_addresses,
    verify_address,
)
from app.approval_settings import (
    TASK_AUTO_APPROVAL,
    auto_approval_enabled,
    get_auto_approval_settings,
    report_auto_approval_key,
    save_auto_approval,
    save_auto_approval_confidence,
)
from app.database import BASE_DIR, SessionLocal, get_db, init_db
from app.image_hash import compute_dhash
from app.models import (
    PointTransaction,
    Reward,
    Submission,
    Task,
    TaskParticipation,
    User,
    UserReward,
)
from app.moderation import run_submission_verification, run_task_premoderation
from app.seed import seed_database
from app.validation import (
    ALLOWED_PHOTO_EXTENSIONS,
    MAX_PHOTO_BYTES,
    MIN_CRITERION_LENGTH,
    MIN_OFFLINE_CODE_LENGTH,
    MIN_POLL_QUESTION_LENGTH,
    MIN_TASK_DESCRIPTION_LENGTH,
    MIN_TASK_STEPS_LENGTH,
    MIN_TASK_TITLE_LENGTH,
    find_prohibited_content,
    validate_report_text_value,
)

UPLOADS_DIR = Path(os.getenv("UPLOADS_DIR", str(BASE_DIR / "uploads"))).resolve()
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

KAZAN_TZ = timezone(timedelta(hours=3))
ALLOWED_LOCATION_TYPES = {"address", "multi", "online"}
ALLOWED_SCHEDULE_MODES = {"flexible", "fixed"}
ALLOWED_VERIFICATION_MODES = {"manual", "poll", "code"}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    db = SessionLocal()
    try:
        seed_database(db, force_reset=False)
    finally:
        db.close()
    yield


app = FastAPI(
    title="Город говорит спасибо — API",
    description="MVP прототип платформы городских заданий и автоматизированной модерации («Моя Казань»)",
    version="0.2.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")


# ---------- Datetime & Task Validation Helpers ----------


def _parse_kazan_datetime(raw: str, field_label: str, *, allow_date_only: bool = True) -> datetime:
    value = (raw or "").strip()
    if not value:
        raise HTTPException(status_code=422, detail=f"Поле «{field_label}» обязательно для заполнения.")
    # Date-only backward compatibility (YYYY-MM-DD -> 23:59 Kazan time)
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        if not allow_date_only:
            raise HTTPException(status_code=422, detail=f"Укажите время в поле «{field_label}».")
        try:
            dt = datetime.strptime(value, "%Y-%m-%d").replace(hour=23, minute=59, tzinfo=KAZAN_TZ)
            return dt
        except ValueError:
            raise HTTPException(status_code=422, detail=f"Некорректная календарная дата в поле «{field_label}».")
    try:
        dt = datetime.fromisoformat(value)
    except ValueError:
        raise HTTPException(
            status_code=422,
            detail=f"Некорректная дата или время в поле «{field_label}» (ожидается реальная дата и время, Казань UTC+3).",
        )
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=KAZAN_TZ)
    return dt.astimezone(KAZAN_TZ)


def _format_kazan_iso(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(KAZAN_TZ).isoformat(timespec="minutes")


def _utc_to_kazan(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(KAZAN_TZ)


# ---------- Pydantic schemas ----------


class PollQuestionInput(BaseModel):
    id: str
    question: str
    options: list[str]


class TaskCoordinateInput(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    label: str = ""


class StartTaskRequest(BaseModel):
    resident_id: int = 1


class TaskCreate(BaseModel):
    organizer_id: int = 2
    title: str = Field(..., min_length=1, max_length=200)
    description: str = Field(..., min_length=1)
    category: str = "subbotnik"

    # Место и время
    location_type: str = "online"  # address | multi | online
    address_raw: str | None = None
    address_normalized: str | None = None
    location_zone: str | None = None
    location_addresses: list[str] | None = Field(default=None, max_length=10)
    coordinates: list[TaskCoordinateInput] | None = None

    schedule_mode: str = "flexible"  # flexible | fixed
    event_start_at: str | None = None
    event_end_at: str | None = None
    report_deadline_at: str | None = None
    deadline: str | None = None
    duration_minutes: StrictInt | None = None
    max_participants: StrictInt | None = None

    # Порядок выполнения и критерии
    steps_instructions: str = ""
    training_material: str | None = None
    conditions: str = ""
    criteria: list[str] | None = None

    # Подтверждение и баллы
    points: StrictInt
    is_one_time: bool = True
    requires_photo: bool = False
    photo_requirement_note: str | None = None
    verification_mode: str = "manual"
    poll_questions: list[PollQuestionInput] | None = None
    offline_codes: list[str] | None = None

    # Дополнительно
    participant_note: str | None = None

    @field_validator("points")
    @classmethod
    def validate_points(cls, v: int) -> int:
        if v < 1 or v > 10000:
            raise ValueError("Баллы должны быть целым числом от 1 до 10 000.")
        return v

    @field_validator("duration_minutes")
    @classmethod
    def validate_duration(cls, v: int | None) -> int | None:
        if v is not None and v < 1:
            raise ValueError("Длительность должна быть положительным целым числом (в минутах).")
        return v

    @field_validator("max_participants")
    @classmethod
    def validate_max_participants(cls, v: int | None) -> int | None:
        if v is not None and v < 1:
            raise ValueError("Количество мест должно быть положительным целым числом.")
        return v


class TaskModerationRequest(BaseModel):
    decision: str  # approved | rejected
    comment: str = ""


class SubmissionReviewRequest(BaseModel):
    decision: str  # approved | needs_revision | rejected
    comment: str = ""


class AutoApprovalRequest(BaseModel):
    enabled: StrictBool | None = None
    min_confidence: float | None = Field(default=None, ge=0.0, le=1.0)

    @field_validator("min_confidence", mode="before")
    @classmethod
    def reject_bool_confidence(cls, v: Any) -> Any:
        if isinstance(v, bool):
            raise ValueError("Порог уверенности должен быть числом от 0 до 1.")
        return v

    @field_validator("min_confidence")
    @classmethod
    def validate_min_confidence(cls, v: float | None) -> float | None:
        if v is not None and not math.isfinite(v):
            raise ValueError("Порог уверенности должен быть числом от 0 до 1.")
        return v


class RedeemRequest(BaseModel):
    user_id: int = 1


# ---------- Helpers ----------


def _normalize_verification_mode(mode: str) -> str:
    return "manual" if mode == "ai_assist" else mode


def _parse_json(raw: str | None, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return default


def _verify_task_address(address: str) -> dict[str, Any]:
    try:
        verified = verify_address(address)
    except AddressDirectoryUnavailableError:
        raise HTTPException(status_code=503, detail="Справочник временно недоступен") from None
    if not verified["found"]:
        raise HTTPException(status_code=422, detail=f"Адрес не найден: {address}")
    return verified


def _validate_and_normalize_task_payload(payload: TaskCreate, previous_task: Task | None = None) -> dict[str, Any]:
    verification_mode = _normalize_verification_mode(payload.verification_mode)
    title = payload.title.strip()
    description = payload.description.strip()
    if len(title) < MIN_TASK_TITLE_LENGTH:
        raise HTTPException(
            status_code=422,
            detail=f"Название задания должно содержать минимум {MIN_TASK_TITLE_LENGTH} символов.",
        )
    if len(description) < MIN_TASK_DESCRIPTION_LENGTH:
        raise HTTPException(
            status_code=422,
            detail=f"Описание и цель задания должны содержать минимум {MIN_TASK_DESCRIPTION_LENGTH} символов.",
        )

    if verification_mode not in ALLOWED_VERIFICATION_MODES:
        raise HTTPException(status_code=422, detail="Неизвестный способ подтверждения.")

    if payload.requires_photo and verification_mode != "manual":
        raise HTTPException(
            status_code=422,
            detail="Требование фото доступно только для способов подтверждения, поддерживающих вложения.",
        )

    if payload.location_type not in ALLOWED_LOCATION_TYPES:
        raise HTTPException(status_code=422, detail="Выберите формат места: address, multi или online.")

    address_raw: str | None = None
    address_normalized: str | None = None
    address_verified_source: str | None = None
    location_zone: str | None = None
    coordinates_list: list[dict[str, Any]] = []

    if payload.location_type == "address":
        candidate = (payload.address_normalized or payload.address_raw or "").strip()
        if not candidate:
            raise HTTPException(status_code=422, detail="Укажите и выберите адрес проведения из подсказок.")
        if (
            previous_task is not None
            and previous_task.location_type == "address"
            and previous_task.address_normalized == candidate
            and previous_task.address_verified_source
        ):
            coordinates_list = _parse_json(previous_task.coordinates_json, [])
        if coordinates_list:
            address_normalized = previous_task.address_normalized
            address_verified_source = previous_task.address_verified_source
        else:
            verified = _verify_task_address(candidate)
            address_normalized = verified["normalized_address"]
            address_verified_source = verified["source"]
            coordinates_list = [{
                "lat": verified["lat"],
                "lng": verified["lng"],
                "label": address_normalized,
            }]
        address_raw = (payload.address_raw or candidate).strip()
    elif payload.location_type == "multi":
        zone = (payload.location_zone or "").strip()
        previous_points = (
            _parse_json(previous_task.coordinates_json, [])
            if previous_task is not None and previous_task.location_type == "multi"
            else []
        )
        if payload.location_addresses is not None:
            saved_points = {point.get("label"): point for point in previous_points if point.get("label")}
            for address in dict.fromkeys(address.strip() for address in payload.location_addresses):
                if address in saved_points:
                    coordinates_list.append(saved_points[address])
                else:
                    verified = _verify_task_address(address)
                    coordinates_list.append({
                        "lat": verified["lat"],
                        "lng": verified["lng"],
                        "label": verified["normalized_address"],
                    })
        elif payload.coordinates is not None:
            coordinates_list = [c.model_dump() for c in payload.coordinates]
        else:
            coordinates_list = previous_points

        if not zone and not coordinates_list:
            raise HTTPException(
                status_code=422,
                detail="Опишите зону выполнения или добавьте места из справочника.",
            )
        location_zone = zone or None
    else:
        # online: address and zone are hidden and omitted
        address_raw = None
        address_normalized = None
        address_verified_source = None
        location_zone = None
        coordinates_list = []

    if payload.schedule_mode not in ALLOWED_SCHEDULE_MODES:
        raise HTTPException(status_code=422, detail="Некорректный режим расписания (flexible или fixed).")

    deadline_source = payload.report_deadline_at or payload.deadline
    if not deadline_source:
        raise HTTPException(status_code=422, detail="Укажите срок выполнения и отправки отчёта.")
    deadline_dt = _parse_kazan_datetime(
        deadline_source, "Срок выполнения и отправки отчёта", allow_date_only=not payload.report_deadline_at,
    )

    if deadline_dt <= datetime.now(KAZAN_TZ):
        raise HTTPException(
            status_code=422,
            detail="Срок выполнения и отправки отчёта должен быть в будущем (часовой пояс Казани, UTC+3).",
        )

    event_start_iso: str | None = None
    event_end_iso: str | None = None
    if payload.schedule_mode == "fixed":
        if not payload.event_start_at:
            raise HTTPException(status_code=422, detail="Укажите дату и время начала проведения.")
        start_dt = _parse_kazan_datetime(payload.event_start_at, "Начало проведения", allow_date_only=False)
        event_start_iso = _format_kazan_iso(start_dt)
        if payload.event_end_at:
            end_dt = _parse_kazan_datetime(payload.event_end_at, "Окончание проведения", allow_date_only=False)
            if end_dt <= start_dt:
                raise HTTPException(
                    status_code=422,
                    detail="Время окончания проведения должно быть позже времени начала.",
                )
            event_end_iso = _format_kazan_iso(end_dt)
            if deadline_dt < end_dt:
                raise HTTPException(
                    status_code=422,
                    detail="Срок отправки отчёта не может быть раньше окончания проведения задания.",
                )
        if deadline_dt < start_dt:
            raise HTTPException(
                status_code=422,
                detail="Срок отправки отчёта не может быть раньше начала проведения задания.",
            )

    # Criteria & conditions
    clean_criteria = [c.strip() for c in (payload.criteria or []) if c and c.strip()]
    clean_conditions = (payload.conditions or "").strip()
    if not clean_criteria and clean_conditions:
        clean_criteria = [clean_conditions]
    if not clean_criteria:
        raise HTTPException(
            status_code=422,
            detail="Добавьте хотя бы один критерий в поле «Условия выполнения и критерии проверки».",
        )
    for item in clean_criteria:
        if len(item) < MIN_CRITERION_LENGTH:
            raise HTTPException(
                status_code=422,
                detail=f"Каждый критерий проверки должен содержать минимум {MIN_CRITERION_LENGTH} символов.",
            )
    if not clean_conditions:
        clean_conditions = "; ".join(clean_criteria)

    steps_text = (payload.steps_instructions or "").strip()
    if len(steps_text) < MIN_TASK_STEPS_LENGTH:
        raise HTTPException(
            status_code=422,
            detail=f"Поле «Как выполнить задание» должно содержать минимум {MIN_TASK_STEPS_LENGTH} символов.",
        )

    training_text = (payload.training_material or "").strip() or None
    photo_note = (payload.photo_requirement_note or "").strip() or None if payload.requires_photo else None
    participant_note = (payload.participant_note or "").strip() or None

    # Pre-validate prohibited words / personal data across all text fields before saving
    for field_label, field_val in [
        ("Название задания", title),
        ("Описание и цель", description),
        ("Как выполнить задание", steps_text),
        ("Зона выполнения", location_zone),
        ("Обучение перед выполнением", training_text),
        ("Требование к фото", photo_note),
        ("Примечание для участников", participant_note),
        *[(f"Критерий «{c[:30]}»", c) for c in clean_criteria],
    ]:
        prohibited = find_prohibited_content(field_val)
        if prohibited:
            raise HTTPException(status_code=422, detail=f"{field_label}: {prohibited}")

    # Mode-specific pre-validation (poll questions / offline codes)
    if verification_mode == "poll":
        raw_questions = (
            [q.model_dump() for q in payload.poll_questions]
            if payload.poll_questions is not None
            else (_parse_json(previous_task.poll_questions_json, []) if previous_task is not None else [])
        )
        if not raw_questions:
            raise HTTPException(status_code=422, detail="Для мини-опроса добавьте хотя бы один вопрос.")
        for q in raw_questions:
            q_text = str(q.get("question", "")).strip()
            opts = [str(o).strip() for o in (q.get("options") or []) if str(o).strip()]
            if len(q_text) < MIN_POLL_QUESTION_LENGTH:
                raise HTTPException(
                    status_code=422,
                    detail=f"Текст вопроса мини-опроса должен содержать минимум {MIN_POLL_QUESTION_LENGTH} символа.",
                )
            if len(set(o.lower() for o in opts)) < 2:
                raise HTTPException(
                    status_code=422,
                    detail="Для каждого вопроса мини-опроса укажите минимум 2 разных варианта ответа.",
                )
            prohibited_q = find_prohibited_content(f"{q_text} {' '.join(opts)}")
            if prohibited_q:
                raise HTTPException(status_code=422, detail=f"Мини-опрос: {prohibited_q}")

    elif verification_mode == "code":
        raw_codes = (
            [c.strip().upper() for c in payload.offline_codes if c and c.strip()]
            if payload.offline_codes is not None
            else (
                [str(item.get("code", "")).strip().upper() for item in _parse_json(previous_task.offline_codes_json, [])]
                if previous_task is not None
                else []
            )
        )
        if not raw_codes:
            raise HTTPException(status_code=422, detail="Для офлайн-подтверждения добавьте хотя бы один одноразовый код.")
        if any(len(c) < MIN_OFFLINE_CODE_LENGTH for c in raw_codes):
            raise HTTPException(
                status_code=422,
                detail=f"Каждый одноразовый код должен содержать минимум {MIN_OFFLINE_CODE_LENGTH} символа.",
            )
        if len(set(raw_codes)) != len(raw_codes):
            raise HTTPException(
                status_code=422,
                detail="Одноразовые коды в одном задании не должны повторяться.",
            )

    return {
        "title": title,
        "description": description,
        "category": payload.category,
        "location_type": payload.location_type,
        "address_raw": address_raw,
        "address_normalized": address_normalized,
        "address_verified_source": address_verified_source,
        "location_zone": location_zone,
        "coordinates_json": json.dumps(coordinates_list, ensure_ascii=False),
        "schedule_mode": payload.schedule_mode,
        "event_start_at": event_start_iso,
        "event_end_at": event_end_iso,
        "report_deadline_at": _format_kazan_iso(deadline_dt),
        "deadline": deadline_dt.strftime("%Y-%m-%d"),
        "duration_minutes": payload.duration_minutes,
        "max_participants": payload.max_participants,
        "steps_instructions": steps_text,
        "training_material": training_text,
        "conditions": clean_conditions,
        "criteria_json": json.dumps(clean_criteria, ensure_ascii=False),
        "points": payload.points,
        "is_one_time": payload.is_one_time,
        "requires_photo": payload.requires_photo,
        "photo_requirement_note": photo_note,
        "verification_mode": verification_mode,
        "participant_note": participant_note,
    }


def _serialize_task(task: Task, include_codes: bool = False) -> dict[str, Any]:
    codes = _parse_json(task.offline_codes_json, [])
    criteria = _parse_json(task.criteria_json, [])
    if not criteria and task.conditions:
        criteria = [task.conditions]
    return {
        "id": task.id,
        "organizer_id": task.organizer_id,
        "organizer_name": task.organizer.name if task.organizer else "Организатор",
        "title": task.title,
        "description": task.description,
        "category": task.category,
        "location_type": task.location_type or "online",
        "address_raw": task.address_raw,
        "address_normalized": task.address_normalized,
        "address_verified_source": task.address_verified_source,
        "location_zone": task.location_zone,
        "coordinates": _parse_json(task.coordinates_json, []),
        "schedule_mode": task.schedule_mode or "flexible",
        "event_start_at": task.event_start_at,
        "event_end_at": task.event_end_at,
        "report_deadline_at": task.report_deadline_at or f"{task.deadline}T23:59+03:00",
        "deadline": task.deadline,
        "duration_minutes": task.duration_minutes,
        "max_participants": task.max_participants,
        "steps_instructions": task.steps_instructions or "",
        "training_material": task.training_material,
        "conditions": task.conditions,
        "criteria": criteria,
        "points": task.points,
        "is_one_time": task.is_one_time,
        "requires_photo": task.requires_photo,
        "photo_requirement_note": task.photo_requirement_note,
        "verification_mode": _normalize_verification_mode(task.verification_mode),
        "poll_questions": _parse_json(task.poll_questions_json, []),
        "offline_codes": codes if include_codes else [],
        "available_codes_count": sum(1 for c in codes if c.get("used_by") is None),
        "participant_note": task.participant_note,
        "status": task.status,
        "auto_moderated": task.auto_moderated,
        "moderation_comment": task.moderation_comment,
        "ai_precheck": _parse_json(task.ai_precheck_json, None),
        "created_at": task.created_at.isoformat() if task.created_at else None,
    }


def _serialize_submission(sub: Submission) -> dict[str, Any]:
    task = sub.task
    task_criteria = _parse_json(task.criteria_json, []) if task else []
    if not task_criteria and task and task.conditions:
        task_criteria = [task.conditions]
    return {
        "id": sub.id,
        "task_id": sub.task_id,
        "task_title": task.title if task else "",
        "task_points": task.points if task else 0,
        "task_verification_mode": _normalize_verification_mode(task.verification_mode) if task else "manual",
        "task_conditions": task.conditions if task else "",
        "task_criteria": task_criteria,
        "task_requires_photo": task.requires_photo if task else False,
        "task_organizer_id": task.organizer_id if task else None,
        "resident_id": sub.resident_id,
        "resident_name": sub.resident.name if sub.resident else "Житель",
        "report_text": sub.report_text,
        "photo_url": f"/uploads/{Path(sub.photo_path).name}" if sub.photo_path else None,
        "photo_hash": sub.photo_hash,
        "poll_answers": _parse_json(sub.poll_answers_json, None),
        "submitted_code": sub.submitted_code,
        "status": sub.status,
        "reviewer_comment": sub.reviewer_comment,
        "ai_verdict": sub.ai_verdict,
        "ai_confidence": sub.ai_confidence,
        "ai_summary": sub.ai_summary,
        "ai_trace": _parse_json(sub.ai_trace_json, []),
        "auto_processed": sub.auto_processed,
        "duplicate_flag": sub.duplicate_flag,
        "created_at": sub.created_at.isoformat() if sub.created_at else None,
        "updated_at": sub.updated_at.isoformat() if sub.updated_at else None,
    }


def _compute_participation_view(db: Session, participation: TaskParticipation) -> dict[str, Any]:
    task = participation.task
    resident_id = participation.resident_id
    latest_sub = (
        db.query(Submission)
        .filter(Submission.task_id == task.id, Submission.resident_id == resident_id)
        .order_by(Submission.id.desc())
        .first()
    )
    tx_rows = (
        db.query(PointTransaction)
        .filter(
            PointTransaction.user_id == resident_id,
            PointTransaction.task_id == task.id,
            PointTransaction.delta > 0,
        )
        .all()
    )
    points_awarded = sum(t.delta for t in tx_rows)

    deadline_raw = task.report_deadline_at or task.deadline
    deadline_dt = _parse_kazan_datetime(deadline_raw, "Срок выполнения")
    now_kzn = datetime.now(KAZAN_TZ)
    is_past_deadline = now_kzn > deadline_dt
    is_closed = is_past_deadline or task.status == "completed"

    if participation.status == "cancelled":
        bucket = "archive"
        effective_status = "cancelled"
        can_submit = False
        upd_kzn = _utc_to_kazan(participation.updated_at)
        relevant_date = upd_kzn.isoformat(timespec="minutes")
        sort_ts = upd_kzn.timestamp()
    elif latest_sub and latest_sub.status in ("pending_organizer", "escalated_moderator"):
        # Submitted on time: remains "in_review" even after deadline passes
        bucket = "in_review"
        effective_status = latest_sub.status
        can_submit = False
        cr_kzn = _utc_to_kazan(latest_sub.created_at)
        relevant_date = cr_kzn.isoformat(timespec="minutes")
        sort_ts = cr_kzn.timestamp()
    elif (latest_sub and latest_sub.status == "approved") or (task.is_one_time and points_awarded > 0):
        bucket = "archive"
        effective_status = "approved"
        can_submit = (not task.is_one_time) and (not is_closed)
        ref_dt = _utc_to_kazan(latest_sub.updated_at if latest_sub else participation.updated_at)
        relevant_date = ref_dt.isoformat(timespec="minutes")
        sort_ts = ref_dt.timestamp()
    elif latest_sub and latest_sub.status == "rejected":
        bucket = "archive"
        effective_status = "rejected"
        can_submit = False
        upd_kzn = _utc_to_kazan(latest_sub.updated_at)
        relevant_date = upd_kzn.isoformat(timespec="minutes")
        sort_ts = upd_kzn.timestamp()
    elif latest_sub and latest_sub.status == "needs_revision":
        if is_closed:
            bucket = "archive"
            effective_status = "expired"
            can_submit = False
            relevant_date = _format_kazan_iso(deadline_dt)
            sort_ts = deadline_dt.timestamp()
        else:
            bucket = "in_progress"
            effective_status = "needs_revision"
            can_submit = True
            relevant_date = _format_kazan_iso(deadline_dt)
            sort_ts = deadline_dt.timestamp()
    else:
        if is_closed:
            bucket = "archive"
            effective_status = "expired"
            can_submit = False
            relevant_date = _format_kazan_iso(deadline_dt)
            sort_ts = deadline_dt.timestamp()
        else:
            bucket = "in_progress"
            effective_status = "in_progress"
            can_submit = True
            relevant_date = _format_kazan_iso(deadline_dt)
            sort_ts = deadline_dt.timestamp()

    return {
        "id": participation.id,
        "task_id": task.id,
        "resident_id": resident_id,
        "bucket": bucket,
        "effective_status": effective_status,
        "can_submit": can_submit,
        "is_past_deadline": is_past_deadline,
        "points_awarded": points_awarded,
        "relevant_date": relevant_date,
        "started_at": _utc_to_kazan(participation.started_at).isoformat(timespec="minutes"),
        "latest_submission": _serialize_submission(latest_sub) if latest_sub else None,
        "task": _serialize_task(task, include_codes=False),
        "_sort_ts": sort_ts,
        "_deadline_ts": deadline_dt.timestamp(),
    }


def award_points_idempotent(db: Session, user_id: int, task: Task) -> tuple[bool, int, str]:
    """Award points once per one-time task inside the caller's transaction using a DB savepoint + UNIQUE index."""
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    if task.is_one_time:
        existing = (
            db.query(PointTransaction)
            .filter(
                PointTransaction.user_id == user_id,
                PointTransaction.task_id == task.id,
                PointTransaction.delta > 0,
            )
            .first()
        )
        if existing:
            return False, 0, "Баллы по этому одноразовому заданию уже начислялись ранее."

    try:
        with db.begin_nested():
            tx = PointTransaction(
                user_id=user_id,
                task_id=task.id,
                delta=task.points,
                reason=f"Выполнение задания «{task.title}»",
            )
            db.add(tx)
            db.query(User).filter(User.id == user_id).update(
                {User.points_balance: User.points_balance + task.points},
                synchronize_session=False,
            )
            db.flush()
    except IntegrityError:
        db.refresh(user)
        return False, 0, "Повторное начисление по одноразовому заданию заблокировано."
    return True, task.points, f"Начислено +{task.points} баллов."


# ---------- Routes ----------


@app.get("/health")
def health():
    return {"status": "ok"}


def _apply_auto_approval_patch(db: Session, key: str, payload: AutoApprovalRequest) -> dict[str, bool | float]:
    if payload.enabled is None and payload.min_confidence is None:
        raise HTTPException(status_code=422, detail="Укажите enabled или min_confidence.")
    if payload.enabled is not None:
        save_auto_approval(db, key, payload.enabled)
    if payload.min_confidence is not None:
        save_auto_approval_confidence(db, key, payload.min_confidence)
    return get_auto_approval_settings(db, key)


@app.get("/api/settings/auto-approval/tasks")
def get_task_auto_approval(db: Session = Depends(get_db)):
    return get_auto_approval_settings(db, TASK_AUTO_APPROVAL)


@app.patch("/api/settings/auto-approval/tasks")
def set_task_auto_approval(payload: AutoApprovalRequest, db: Session = Depends(get_db)):
    return _apply_auto_approval_patch(db, TASK_AUTO_APPROVAL, payload)


def _organizer_approval_key(db: Session, organizer_id: int) -> str:
    organizer = db.get(User, organizer_id)
    if organizer is None or organizer.role != "organizer":
        raise HTTPException(status_code=404, detail="Организация не найдена.")
    return report_auto_approval_key(organizer_id)


@app.get("/api/organizers/{organizer_id}/settings/auto-approval/reports")
def get_report_auto_approval(organizer_id: int, db: Session = Depends(get_db)):
    key = _organizer_approval_key(db, organizer_id)
    return get_auto_approval_settings(db, key)


@app.patch("/api/organizers/{organizer_id}/settings/auto-approval/reports")
def set_report_auto_approval(organizer_id: int, payload: AutoApprovalRequest, db: Session = Depends(get_db)):
    key = _organizer_approval_key(db, organizer_id)
    return _apply_auto_approval_patch(db, key, payload)


@app.get("/api/addresses/suggest")
def get_address_suggestions(q: str = Query("", max_length=300)):
    try:
        return suggest_addresses(q)
    except AddressDirectoryUnavailableError:
        raise HTTPException(status_code=503, detail="Справочник временно недоступен")


@app.get("/api/users")
def list_users(db: Session = Depends(get_db)):
    users = db.query(User).order_by(User.id).all()
    return [
        {
            "id": u.id,
            "name": u.name,
            "role": u.role,
            "department": u.department,
            "points_balance": u.points_balance,
        }
        for u in users
    ]


@app.get("/api/users/{user_id}/profile")
def get_user_profile(user_id: int, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    transactions = (
        db.query(PointTransaction)
        .filter(PointTransaction.user_id == user_id)
        .order_by(PointTransaction.id.desc())
        .all()
    )
    submissions = (
        db.query(Submission)
        .filter(Submission.resident_id == user_id)
        .order_by(Submission.id.desc())
        .all()
    )
    my_rewards = (
        db.query(UserReward)
        .filter(UserReward.user_id == user_id)
        .order_by(UserReward.id.desc())
        .all()
    )
    completed_task_ids = [
        tx.task_id for tx in transactions if tx.task_id is not None and tx.delta > 0
    ]

    return {
        "user": {
            "id": user.id,
            "name": user.name,
            "role": user.role,
            "department": user.department,
            "points_balance": user.points_balance,
        },
        "completed_task_ids": completed_task_ids,
        "transactions": [
            {
                "id": t.id,
                "task_id": t.task_id,
                "reward_id": t.reward_id,
                "delta": t.delta,
                "reason": t.reason,
                "created_at": t.created_at.isoformat() if t.created_at else None,
            }
            for t in transactions
        ],
        "submissions": [_serialize_submission(s) for s in submissions],
        "rewards": [
            {
                "id": ur.id,
                "reward_id": ur.reward_id,
                "title": ur.reward.title if ur.reward else "",
                "partner_name": ur.reward.partner_name if ur.reward else "",
                "cost_points": ur.reward.cost_points if ur.reward else 0,
                "promo_code": ur.promo_code,
                "qr_payload": ur.qr_payload,
                "created_at": ur.created_at.isoformat() if ur.created_at else None,
            }
            for ur in my_rewards
        ],
    }


@app.get("/api/tasks")
def list_tasks(
    role: str = Query("resident"),
    status: str | None = Query(None),
    organizer_id: int | None = Query(None),
    resident_id: int | None = Query(None),
    db: Session = Depends(get_db),
):
    query = db.query(Task)
    if role == "resident":
        query = query.filter(Task.status == "approved")
    else:
        if status:
            query = query.filter(Task.status == status)
        if organizer_id is not None:
            query = query.filter(Task.organizer_id == organizer_id)

    tasks = query.order_by(Task.id.desc()).all()

    if role == "resident":
        now_kzn = datetime.now(KAZAN_TZ)
        participated_task_ids: set[int] = set()
        awarded_task_ids: set[int] = set()
        if resident_id is not None:
            parts = (
                db.query(TaskParticipation.task_id)
                .filter(TaskParticipation.resident_id == resident_id)
                .all()
            )
            participated_task_ids = {row[0] for row in parts}
            txs = (
                db.query(PointTransaction.task_id)
                .filter(
                    PointTransaction.user_id == resident_id,
                    PointTransaction.task_id.isnot(None),
                    PointTransaction.delta > 0,
                )
                .all()
            )
            awarded_task_ids = {row[0] for row in txs if row[0] is not None}

        available: list[Task] = []
        for t in tasks:
            deadline_dt = _parse_kazan_datetime(t.report_deadline_at or t.deadline, "Срок выполнения")
            if now_kzn > deadline_dt:
                continue
            if resident_id is not None:
                if t.id in participated_task_ids:
                    continue
                if t.is_one_time and t.id in awarded_task_ids:
                    continue
            available.append(t)
        tasks = available

    include_codes = role in ("organizer", "moderator")
    return [_serialize_task(t, include_codes=include_codes) for t in tasks]


@app.get("/api/tasks/{task_id}")
def get_task_detail(
    task_id: int,
    resident_id: int | None = Query(None),
    role: str = Query("resident"),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Задание не найдено")

    participation_view = None
    if resident_id is not None:
        part = (
            db.query(TaskParticipation)
            .filter(TaskParticipation.task_id == task_id, TaskParticipation.resident_id == resident_id)
            .first()
        )
        if part:
            view = _compute_participation_view(db, part)
            view.pop("_sort_ts", None)
            view.pop("_deadline_ts", None)
            participation_view = view

    if role == "resident" and task.status != "approved" and participation_view is None:
        raise HTTPException(status_code=404, detail="Задание не опубликовано и недоступно.")

    return {
        "task": _serialize_task(task, include_codes=role in ("organizer", "moderator")),
        "participation": participation_view,
    }


@app.post("/api/tasks/{task_id}/start")
def start_task_participation(task_id: int, payload: StartTaskRequest, db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Задание не найдено")
    if task.status == "completed":
        raise HTTPException(status_code=400, detail="Задание завершено организатором.")
    if task.status != "approved":
        raise HTTPException(status_code=400, detail="Задание ещё не опубликовано и недоступно для участия.")

    user = db.query(User).filter(User.id == payload.resident_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    existing = (
        db.query(TaskParticipation)
        .filter(
            TaskParticipation.task_id == task_id,
            TaskParticipation.resident_id == payload.resident_id,
        )
        .first()
    )
    if existing:
        view = _compute_participation_view(db, existing)
        view.pop("_sort_ts", None)
        view.pop("_deadline_ts", None)
        return {"participation": view, "already_started": True}

    deadline_dt = _parse_kazan_datetime(task.report_deadline_at or task.deadline, "Срок выполнения")
    if datetime.now(KAZAN_TZ) > deadline_dt:
        raise HTTPException(status_code=400, detail="Приём отчётов завершён.")

    part = TaskParticipation(task_id=task_id, resident_id=payload.resident_id, status="in_progress")
    db.add(part)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        part = (
            db.query(TaskParticipation)
            .filter(
                TaskParticipation.task_id == task_id,
                TaskParticipation.resident_id == payload.resident_id,
            )
            .first()
        )
        view = _compute_participation_view(db, part)
        view.pop("_sort_ts", None)
        view.pop("_deadline_ts", None)
        return {"participation": view, "already_started": True}

    db.refresh(part)
    view = _compute_participation_view(db, part)
    view.pop("_sort_ts", None)
    view.pop("_deadline_ts", None)
    return {"participation": view, "already_started": False}


@app.get("/api/participations")
def list_participations(resident_id: int = Query(1), db: Session = Depends(get_db)):
    parts = (
        db.query(TaskParticipation)
        .filter(TaskParticipation.resident_id == resident_id)
        .all()
    )
    computed = [_compute_participation_view(db, p) for p in parts]

    in_progress = sorted(
        [c for c in computed if c["bucket"] == "in_progress"],
        key=lambda x: x["_deadline_ts"],
    )
    in_review = sorted(
        [c for c in computed if c["bucket"] == "in_review"],
        key=lambda x: x["_sort_ts"],
        reverse=True,
    )
    archive = sorted(
        [c for c in computed if c["bucket"] == "archive"],
        key=lambda x: x["_sort_ts"],
        reverse=True,
    )

    for grp in (in_progress, in_review, archive):
        for item in grp:
            item.pop("_sort_ts", None)
            item.pop("_deadline_ts", None)

    return {
        "in_progress": in_progress,
        "in_review": in_review,
        "archive": archive,
        "counts": {
            "in_progress": len(in_progress),
            "in_review": len(in_review),
            "archive": len(archive),
        },
    }


def _apply_task_premoderation(db: Session, task: Task) -> None:
    precheck = run_task_premoderation(db, task)
    task.ai_precheck_json = json.dumps(precheck, ensure_ascii=False)
    task.auto_moderated = precheck["auto_approve"] and auto_approval_enabled(db, TASK_AUTO_APPROVAL)
    task.status = "approved" if task.auto_moderated else "pending_moderation"
    task.moderation_comment = "Задание автоматически согласовано по результатам проверки ИИ." if task.auto_moderated else None


@app.post("/api/tasks", status_code=201)
def create_task(payload: TaskCreate, db: Session = Depends(get_db)):
    organizer = db.get(User, payload.organizer_id)
    if organizer is None or organizer.role != "organizer":
        raise HTTPException(status_code=422, detail="Выберите организацию для задания.")
    normalized = _validate_and_normalize_task_payload(payload)

    poll_json = (
        json.dumps([q.model_dump() for q in payload.poll_questions], ensure_ascii=False)
        if payload.poll_questions
        else None
    )
    codes_json = (
        json.dumps(
            [{"code": c.strip().upper(), "used_by": None} for c in payload.offline_codes if c.strip()],
            ensure_ascii=False,
        )
        if payload.offline_codes
        else None
    )

    task = Task(
        organizer_id=payload.organizer_id,
        poll_questions_json=poll_json,
        offline_codes_json=codes_json,
        status="pending_moderation",
        **normalized,
    )
    db.add(task)
    db.flush()

    _apply_task_premoderation(db, task)

    db.commit()
    db.refresh(task)
    return _serialize_task(task, include_codes=True)


@app.put("/api/tasks/{task_id}")
def update_and_resubmit_task(task_id: int, payload: TaskCreate, db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Задание не найдено")
    if task.status == "completed":
        raise HTTPException(status_code=400, detail="Завершённое задание нельзя редактировать.")

    normalized = _validate_and_normalize_task_payload(payload, previous_task=task)
    for field_name, field_value in normalized.items():
        setattr(task, field_name, field_value)

    if payload.poll_questions is not None:
        task.poll_questions_json = json.dumps([q.model_dump() for q in payload.poll_questions], ensure_ascii=False)
    if payload.offline_codes is not None:
        task.offline_codes_json = json.dumps(
            [{"code": c.strip().upper(), "used_by": None} for c in payload.offline_codes if c.strip()],
            ensure_ascii=False,
        )
    _apply_task_premoderation(db, task)
    db.commit()
    db.refresh(task)
    return _serialize_task(task, include_codes=True)


@app.patch("/api/tasks/{task_id}/complete")
def complete_task(task_id: int, db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Задание не найдено")
    task.status = "completed"
    db.commit()
    db.refresh(task)
    return _serialize_task(task, include_codes=True)


@app.patch("/api/tasks/{task_id}/moderate")
def moderate_task(task_id: int, payload: TaskModerationRequest, db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Задание не найдено")
    if payload.decision not in ("approved", "rejected"):
        raise HTTPException(status_code=400, detail="Допустимые решения: approved или rejected")
    if payload.decision == "rejected" and not payload.comment.strip():
        raise HTTPException(status_code=400, detail="При возврате/отклонении укажите причину")

    task.status = payload.decision
    task.auto_moderated = False
    task.moderation_comment = (
        payload.comment.strip()
        if payload.comment.strip()
        else ("Согласовано модератором." if payload.decision == "approved" else "")
    )
    db.commit()
    db.refresh(task)
    return _serialize_task(task, include_codes=True)


@app.post("/api/tasks/{task_id}/submit", status_code=201)
async def submit_task_report(
    task_id: int,
    resident_id: int = Form(1),
    report_text: str = Form(""),
    poll_answers: str | None = Form(None),
    submitted_code: str | None = Form(None),
    photo: UploadFile | None = File(None),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Задание не найдено")
    if task.status == "completed":
        raise HTTPException(status_code=400, detail="Задание завершено организатором.")
    if task.status != "approved":
        raise HTTPException(status_code=400, detail="Задание не прошло модерацию и недоступно для выполнения")

    deadline_dt = _parse_kazan_datetime(task.report_deadline_at or task.deadline, "Срок выполнения")
    if datetime.now(KAZAN_TZ) > deadline_dt:
        raise HTTPException(status_code=400, detail="Приём отчётов завершён.")

    # Pre-check participation state: block duplicate active review or already completed one-time task
    in_review_sub = (
        db.query(Submission)
        .filter(
            Submission.task_id == task_id,
            Submission.resident_id == resident_id,
            Submission.status.in_(("pending_organizer", "escalated_moderator")),
        )
        .first()
    )
    if in_review_sub:
        raise HTTPException(status_code=400, detail="Ваш отчёт по этому заданию уже находится на проверке.")

    if task.is_one_time:
        already_done = (
            db.query(Submission)
            .filter(
                Submission.task_id == task_id,
                Submission.resident_id == resident_id,
                Submission.status == "approved",
            )
            .first()
        )
        if already_done:
            raise HTTPException(status_code=400, detail="Вы уже выполнили это одноразовое задание.")

    # Pre-validate uploaded photo before saving to disk
    raw_bytes: bytes | None = None
    photo_ext = ".jpg"
    if photo and photo.filename:
        ext = Path(photo.filename).suffix.lower()
        content_type = (photo.content_type or "").lower()
        if ext not in ALLOWED_PHOTO_EXTENSIONS and not content_type.startswith("image/"):
            raise HTTPException(
                status_code=422,
                detail="Допустимы только файлы изображений (JPEG, PNG, WebP, GIF).",
            )
        raw_bytes = await photo.read()
        if not raw_bytes:
            raise HTTPException(status_code=422, detail="Прикреплённый файл изображения пуст.")
        if len(raw_bytes) > MAX_PHOTO_BYTES:
            raise HTTPException(status_code=422, detail="Размер фотографии не должен превышать 10 МБ.")
        photo_ext = ext if ext in ALLOWED_PHOTO_EXTENSIONS else ".jpg"

    # Server-side enforcement of required photo
    if task.requires_photo and _normalize_verification_mode(task.verification_mode) == "manual" and not raw_bytes:
        raise HTTPException(
            status_code=400,
            detail="Для этого задания обязательно приложить фотографию.",
        )

    # Mode-specific pre-validation before saving submission or calling GigaChat
    parsed_poll = None
    if poll_answers:
        try:
            parsed_poll = json.loads(poll_answers)
        except json.JSONDecodeError:
            raise HTTPException(status_code=400, detail="Некорректный JSON ответов опроса")

    if task.verification_mode == "poll":
        if not isinstance(parsed_poll, dict):
            raise HTTPException(status_code=422, detail="Ответьте на все вопросы мини-опроса перед отправкой.")
        questions = _parse_json(task.poll_questions_json, [])
        missing = [q["id"] for q in questions if not str(parsed_poll.get(q["id"], "")).strip()]
        if missing:
            raise HTTPException(
                status_code=422,
                detail=f"Ответьте на все вопросы мини-опроса (не заполнено: {len(missing)} из {len(questions)}).",
            )
        for q in questions:
            allowed_opts = [str(o) for o in (q.get("options") or [])]
            chosen = str(parsed_poll.get(q["id"], "")).strip()
            if allowed_opts and chosen not in allowed_opts:
                raise HTTPException(status_code=422, detail="Выберите допустимый вариант ответа в мини-опросе.")
    elif task.verification_mode == "code":
        clean_code = (submitted_code or "").strip().upper()
        if len(clean_code) < MIN_OFFLINE_CODE_LENGTH:
            raise HTTPException(
                status_code=422,
                detail=f"Введите одноразовый код от координатора (минимум {MIN_OFFLINE_CODE_LENGTH} символа).",
            )
    else:
        report_err = validate_report_text_value(report_text)
        if report_err:
            raise HTTPException(status_code=422, detail=report_err)

    # Ensure participation record exists so the task is tracked in "Мои задания"
    part = (
        db.query(TaskParticipation)
        .filter(TaskParticipation.task_id == task_id, TaskParticipation.resident_id == resident_id)
        .first()
    )
    if not part:
        part = TaskParticipation(task_id=task_id, resident_id=resident_id, status="in_progress")
        db.add(part)
        db.flush()

    photo_path = None
    photo_hash = None
    photo_phash = None
    if raw_bytes:
        photo_hash = hashlib.sha256(raw_bytes).hexdigest()
        photo_phash = compute_dhash(raw_bytes)
        safe_name = f"sub_{task_id}_{resident_id}_{secrets.token_hex(4)}{photo_ext}"
        target = UPLOADS_DIR / safe_name
        target.write_bytes(raw_bytes)
        photo_path = str(target)

    verification = run_submission_verification(
        db=db,
        task=task,
        resident_id=resident_id,
        report_text=report_text,
        photo_path=photo_path,
        photo_hash=photo_hash,
        poll_answers=parsed_poll,
        submitted_code=submitted_code,
        photo_phash=photo_phash,
    )

    sub = Submission(
        task_id=task.id,
        resident_id=resident_id,
        report_text=report_text.strip(),
        photo_path=photo_path,
        photo_hash=photo_hash,
        photo_phash=photo_phash,
        poll_answers_json=json.dumps(parsed_poll, ensure_ascii=False) if parsed_poll else None,
        submitted_code=submitted_code.strip().upper() if submitted_code else None,
        status=verification["status"],
        reviewer_comment=verification["reviewer_comment"],
        ai_verdict=verification["ai_verdict"],
        ai_confidence=verification["ai_confidence"],
        ai_summary=verification["ai_summary"],
        ai_trace_json=json.dumps(verification["trace"], ensure_ascii=False),
        auto_processed=verification["auto_processed"],
        duplicate_flag=verification["duplicate_flag"],
    )
    db.add(sub)
    db.flush()

    points_awarded = 0
    award_message = ""
    if sub.status == "approved":
        awarded, points_awarded, award_message = award_points_idempotent(db, resident_id, task)
        if not awarded and not sub.reviewer_comment:
            sub.reviewer_comment = award_message

    db.commit()
    db.refresh(sub)

    user = db.query(User).filter(User.id == resident_id).first()
    return {
        "submission": _serialize_submission(sub),
        "points_awarded": points_awarded,
        "award_message": award_message,
        "new_balance": user.points_balance if user else 0,
    }


@app.get("/api/submissions")
def list_submissions(
    status: str | None = Query(None),
    task_id: int | None = Query(None),
    organizer_id: int | None = Query(None),
    db: Session = Depends(get_db),
):
    query = db.query(Submission)
    if organizer_id is not None:
        query = query.join(Task, Submission.task_id == Task.id).filter(Task.organizer_id == organizer_id)
    if status:
        query = query.filter(Submission.status == status)
    if task_id:
        query = query.filter(Submission.task_id == task_id)
    subs = query.order_by(Submission.id.desc()).all()
    return [_serialize_submission(s) for s in subs]


@app.patch("/api/submissions/{submission_id}/review")
def review_submission(submission_id: int, payload: SubmissionReviewRequest, db: Session = Depends(get_db)):
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Отчёт не найден")
    if payload.decision not in ("approved", "needs_revision", "rejected", "escalated_moderator"):
        raise HTTPException(
            status_code=400,
            detail="Допустимые решения: approved, needs_revision, rejected, escalated_moderator",
        )
    if payload.decision in ("needs_revision", "rejected", "escalated_moderator") and not payload.comment.strip():
        raise HTTPException(status_code=400, detail="Укажите причину решения")

    sub.status = payload.decision
    points_awarded = 0
    award_message = ""

    if payload.decision == "approved":
        awarded, points_awarded, award_message = award_points_idempotent(db, sub.resident_id, sub.task)
        if payload.comment.strip():
            sub.reviewer_comment = payload.comment.strip()
        elif not awarded:
            sub.reviewer_comment = award_message
        else:
            sub.reviewer_comment = f"Подтверждено организатором. {award_message}"
    elif payload.decision == "escalated_moderator":
        sub.reviewer_comment = f"Передано организатором модератору: {payload.comment.strip()}"
    else:
        sub.reviewer_comment = payload.comment.strip()

    db.commit()
    db.refresh(sub)
    resident = db.query(User).filter(User.id == sub.resident_id).first()
    return {
        "submission": _serialize_submission(sub),
        "points_awarded": points_awarded,
        "award_message": award_message,
        "resident_balance": resident.points_balance if resident else 0,
    }


@app.get("/api/rewards")
def list_rewards(db: Session = Depends(get_db)):
    rewards = db.query(Reward).order_by(Reward.cost_points.asc()).all()
    return [
        {
            "id": r.id,
            "title": r.title,
            "partner_name": r.partner_name,
            "description": r.description,
            "cost_points": r.cost_points,
            "stock": r.stock,
            "category": r.category,
        }
        for r in rewards
    ]


@app.post("/api/rewards/{reward_id}/redeem")
def redeem_reward(reward_id: int, payload: RedeemRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.id == payload.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")
    reward = db.query(Reward).filter(Reward.id == reward_id).first()
    if not reward:
        raise HTTPException(status_code=404, detail="Награда не найдена")
    reserved = (
        db.query(Reward)
        .filter(Reward.id == reward_id, Reward.stock > 0)
        .update({Reward.stock: Reward.stock - 1}, synchronize_session=False)
    )
    if not reserved:
        raise HTTPException(status_code=400, detail="Награда закончилась, списание баллов не выполнено.")
    debited = (
        db.query(User)
        .filter(User.id == user.id, User.points_balance >= reward.cost_points)
        .update({User.points_balance: User.points_balance - reward.cost_points}, synchronize_session=False)
    )
    if not debited:
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail=f"Недостаточно баллов: нужно {reward.cost_points}, доступно {user.points_balance}.",
        )

    promo_code = f"{reward.promo_prefix}-{secrets.token_hex(5).upper()}"
    qr_payload = f"MYKZN:REWARD:{reward.id}:{promo_code}:USER:{user.id}"

    db.add(
        PointTransaction(
            user_id=user.id,
            reward_id=reward.id,
            delta=-reward.cost_points,
            reason=f"Обмен баллов на награду «{reward.title}»",
        )
    )
    ur = UserReward(
        user_id=user.id,
        reward_id=reward.id,
        promo_code=promo_code,
        qr_payload=qr_payload,
    )
    db.add(ur)
    db.commit()
    db.refresh(ur)

    return {
        "user_reward": {
            "id": ur.id,
            "reward_id": reward.id,
            "title": reward.title,
            "partner_name": reward.partner_name,
            "cost_points": reward.cost_points,
            "promo_code": ur.promo_code,
            "qr_payload": ur.qr_payload,
            "created_at": ur.created_at.isoformat() if ur.created_at else None,
        },
        "new_balance": user.points_balance,
        "remaining_stock": reward.stock,
    }


@app.get("/api/stats")
def get_moderation_stats(db: Session = Depends(get_db)):
    total_tasks = db.query(Task).count()
    pending_tasks = db.query(Task).filter(Task.status == "pending_moderation").count()

    total_subs = db.query(Submission).count()
    auto_subs = db.query(Submission).filter(Submission.auto_processed.is_(True)).count()
    escalated_subs = db.query(Submission).filter(Submission.status == "escalated_moderator").count()
    pending_by_organizer = dict(
        db.query(Task.organizer_id, func.count(Submission.id))
        .join(Submission, Submission.task_id == Task.id)
        .filter(Submission.status == "pending_organizer")
        .group_by(Task.organizer_id)
        .all()
    )
    duplicates_caught = db.query(Submission).filter(Submission.duplicate_flag.is_(True)).count()

    automation_rate = round((auto_subs / total_subs) * 100) if total_subs > 0 else 0
    return {
        "total_tasks": total_tasks,
        "pending_tasks": pending_tasks,
        "total_submissions": total_subs,
        "auto_processed_submissions": auto_subs,
        "automation_rate_percent": automation_rate,
        "escalated_submissions": escalated_subs,
        "pending_organizer_submissions": sum(pending_by_organizer.values()),
        "pending_organizer_submissions_by_organizer": pending_by_organizer,
        "duplicates_caught": duplicates_caught,
    }


@app.get("/api/stats/export.csv")
def export_moderation_csv(db: Session = Depends(get_db)):
    tasks = db.query(Task).order_by(Task.id.desc()).all()
    subs = db.query(Submission).order_by(Submission.id.desc()).all()

    total_tasks = len(tasks)
    approved_tasks = sum(1 for t in tasks if t.status == "approved")
    pending_tasks = sum(1 for t in tasks if t.status == "pending_moderation")
    rejected_tasks = sum(1 for t in tasks if t.status == "rejected")
    completed_tasks = sum(1 for t in tasks if t.status == "completed")
    auto_tasks = sum(1 for t in tasks if t.auto_moderated)

    total_subs = len(subs)
    approved_subs = sum(1 for s in subs if s.status == "approved")
    pending_org_subs = sum(1 for s in subs if s.status == "pending_organizer")
    revision_subs = sum(1 for s in subs if s.status == "needs_revision")
    rejected_subs = sum(1 for s in subs if s.status == "rejected")
    escalated_subs = sum(1 for s in subs if s.status == "escalated_moderator")
    auto_subs = sum(1 for s in subs if s.auto_processed)
    duplicates_caught = sum(1 for s in subs if s.duplicate_flag)
    automation_rate = round((auto_subs / total_subs) * 100) if total_subs > 0 else 0

    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";")

    writer.writerow(["Сводка платформы", "Значение"])
    writer.writerow(["Всего заявок на задания", total_tasks])
    writer.writerow(["Заявок согласовано (approved)", approved_tasks])
    writer.writerow(["Заявок на модерации (pending_moderation)", pending_tasks])
    writer.writerow(["Заявок возвращено (rejected)", rejected_tasks])
    writer.writerow(["Заявок завершено (completed)", completed_tasks])
    writer.writerow(["Заявок опубликовано автоматически ИИ", auto_tasks])
    writer.writerow(["Всего отчётов жителей", total_subs])
    writer.writerow(["Отчётов одобрено (approved)", approved_subs])
    writer.writerow(["Отчётов на проверке у организатора (pending_organizer)", pending_org_subs])
    writer.writerow(["Отчётов на доработке (needs_revision)", revision_subs])
    writer.writerow(["Отчётов отклонено (rejected)", rejected_subs])
    writer.writerow(["Спорных отчётов у модератора (escalated_moderator)", escalated_subs])
    writer.writerow(["Отчётов обработано автоматически", auto_subs])
    writer.writerow(["Поймано дублей", duplicates_caught])
    writer.writerow(["Процент автоматизации отчётов (%)", automation_rate])
    writer.writerow([])

    writer.writerow(["Заявки на задания"])
    writer.writerow(
        [
            "ID",
            "Название",
            "Организатор",
            "Категория",
            "Баллы",
            "Статус",
            "Автоопубликовано ИИ",
            "Вердикт ИИ",
            "Уверенность ИИ (%)",
            "Комментарий модератора",
            "Дата создания",
        ]
    )
    for t in tasks:
        precheck = _parse_json(t.ai_precheck_json, None)
        ai_verdict = precheck.get("verdict", "") if isinstance(precheck, dict) else ""
        raw_conf = precheck.get("confidence") if isinstance(precheck, dict) else None
        conf_pct = round(float(raw_conf) * 100) if isinstance(raw_conf, (int, float)) and not isinstance(raw_conf, bool) else ""
        created = _format_kazan_iso(t.created_at) if t.created_at else ""
        writer.writerow(
            [
                t.id,
                t.title,
                t.organizer.name if t.organizer else "",
                t.category,
                t.points,
                t.status,
                "да" if t.auto_moderated else "нет",
                ai_verdict,
                conf_pct,
                t.moderation_comment or "",
                created,
            ]
        )
    writer.writerow([])

    writer.writerow(["Отчёты жителей"])
    writer.writerow(
        [
            "ID",
            "Задание",
            "Житель",
            "Статус",
            "Автообработка",
            "Дубль",
            "Вердикт ИИ",
            "Уверенность ИИ (%)",
            "Комментарий",
            "Дата создания",
        ]
    )
    for s in subs:
        conf_pct = round(s.ai_confidence * 100) if s.ai_confidence is not None else ""
        created = _format_kazan_iso(s.created_at) if s.created_at else ""
        writer.writerow(
            [
                s.id,
                s.task.title if s.task else "",
                s.resident.name if s.resident else "",
                s.status,
                "да" if s.auto_processed else "нет",
                "да" if s.duplicate_flag else "нет",
                s.ai_verdict or "",
                conf_pct,
                s.reviewer_comment or "",
                created,
            ]
        )
    return Response(
        content="\ufeff" + buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="gorod-spasibo-report.csv"',
            "Cache-Control": "no-store",
        },
    )


@app.post("/api/demo/reset")
def reset_demo_data(db: Session = Depends(get_db)):
    seed_database(db, force_reset=True)
    return {"status": "reset_ok"}


if frontend_dir := os.getenv("FRONTEND_DIST_DIR"):
    frontend_dist = Path(frontend_dir)
    app.mount("/assets", StaticFiles(directory=frontend_dist / "assets"), name="frontend-assets")

    @app.api_route("/{page_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def serve_frontend(page_path: str):
        if page_path.split("/", 1)[0] == "api" or "." in page_path.rsplit("/", 1)[-1]:
            raise HTTPException(status_code=404, detail="Страница не найдена")
        return FileResponse(frontend_dist / "index.html", headers={"Cache-Control": "no-cache"})

import hashlib
import json
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import BASE_DIR, SessionLocal, get_db, init_db
from app.models import (
    PlatformSetting,
    PointTransaction,
    Reward,
    Submission,
    Task,
    User,
    UserReward,
)
from app.moderation import run_submission_verification, run_task_premoderation
from app.seed import seed_database

UPLOADS_DIR = BASE_DIR / "uploads"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)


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
    version="0.1.0",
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


# ---------- Pydantic schemas ----------


class PollQuestionInput(BaseModel):
    id: str
    question: str
    options: list[str]


class TaskCreate(BaseModel):
    organizer_id: int = 2
    title: str = Field(..., min_length=1, max_length=200)
    description: str = ""
    category: str = "subbotnik"
    conditions: str = Field(..., min_length=1)
    points: int = Field(..., ge=1, le=500)
    deadline: str = "2026-12-30"
    is_one_time: bool = True
    requires_photo: bool = False
    verification_mode: str = "manual"  # manual | poll | code | ai_assist
    poll_questions: list[PollQuestionInput] | None = None
    offline_codes: list[str] | None = None


class TaskModerationRequest(BaseModel):
    decision: str  # approved | rejected
    comment: str = ""


class SubmissionReviewRequest(BaseModel):
    decision: str  # approved | needs_revision | rejected
    comment: str = ""


class RedeemRequest(BaseModel):
    user_id: int = 1


class AutoApproveSettingRequest(BaseModel):
    enabled: bool


# ---------- Helpers ----------


def _parse_json(raw: str | None, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return default


def _get_auto_approve_enabled(db: Session) -> bool:
    setting = db.query(PlatformSetting).filter(PlatformSetting.key == "auto_approve_safe_tasks").first()
    return setting is not None and setting.value.lower() == "true"


def _serialize_task(task: Task, include_codes: bool = False) -> dict[str, Any]:
    codes = _parse_json(task.offline_codes_json, [])
    return {
        "id": task.id,
        "organizer_id": task.organizer_id,
        "organizer_name": task.organizer.name if task.organizer else "Организатор",
        "title": task.title,
        "description": task.description,
        "category": task.category,
        "conditions": task.conditions,
        "points": task.points,
        "deadline": task.deadline,
        "is_one_time": task.is_one_time,
        "requires_photo": task.requires_photo,
        "verification_mode": task.verification_mode,
        "poll_questions": _parse_json(task.poll_questions_json, []),
        "offline_codes": codes if include_codes else [],
        "available_codes_count": sum(1 for c in codes if c.get("used_by") is None),
        "status": task.status,
        "moderation_comment": task.moderation_comment,
        "ai_precheck": _parse_json(task.ai_precheck_json, None),
        "auto_moderated": task.auto_moderated,
        "created_at": task.created_at.isoformat() if task.created_at else None,
    }


def _serialize_submission(sub: Submission) -> dict[str, Any]:
    return {
        "id": sub.id,
        "task_id": sub.task_id,
        "task_title": sub.task.title if sub.task else "",
        "task_points": sub.task.points if sub.task else 0,
        "task_verification_mode": sub.task.verification_mode if sub.task else "manual",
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


def award_points_idempotent(db: Session, user_id: int, task: Task) -> tuple[bool, int, str]:
    """Award points once per one-time task; database UNIQUE index enforces idempotency."""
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

    tx = PointTransaction(
        user_id=user_id,
        task_id=task.id,
        delta=task.points,
        reason=f"Выполнение задания «{task.title}»",
    )
    db.add(tx)
    user.points_balance += task.points
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        return False, 0, "Повторное начисление по одноразовому заданию заблокировано."
    return True, task.points, f"Начислено +{task.points} баллов."


# ---------- Routes ----------


@app.get("/health")
def health():
    return {"status": "ok"}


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
    db: Session = Depends(get_db),
):
    query = db.query(Task)
    if role == "resident":
        query = query.filter(Task.status == "approved")
    elif status:
        query = query.filter(Task.status == status)
    tasks = query.order_by(Task.id.desc()).all()
    include_codes = role in ("organizer", "moderator")
    return [_serialize_task(t, include_codes=include_codes) for t in tasks]


@app.post("/api/tasks", status_code=201)
def create_task(payload: TaskCreate, db: Session = Depends(get_db)):
    if payload.verification_mode not in ("manual", "poll", "code", "ai_assist"):
        raise HTTPException(status_code=400, detail="Неизвестный способ подтверждения")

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
        title=payload.title.strip(),
        description=payload.description.strip(),
        category=payload.category,
        conditions=payload.conditions.strip(),
        points=payload.points,
        deadline=payload.deadline,
        is_one_time=payload.is_one_time,
        requires_photo=payload.requires_photo,
        verification_mode=payload.verification_mode,
        poll_questions_json=poll_json,
        offline_codes_json=codes_json,
        status="pending_moderation",
    )
    db.add(task)
    db.flush()

    precheck = run_task_premoderation(db, task)
    task.ai_precheck_json = json.dumps(precheck, ensure_ascii=False)

    if (
        _get_auto_approve_enabled(db)
        and precheck["verdict"] == "approve"
        and precheck["risk_level"] == "low"
        and precheck["confidence"] >= 0.85
    ):
        task.status = "approved"
        task.auto_moderated = True
        task.moderation_comment = "Автосогласовано по правилам модерации (низкий риск, без замечаний)."

    db.commit()
    db.refresh(task)
    return _serialize_task(task, include_codes=True)


@app.put("/api/tasks/{task_id}")
def update_and_resubmit_task(task_id: int, payload: TaskCreate, db: Session = Depends(get_db)):
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Задание не найдено")

    task.title = payload.title.strip()
    task.description = payload.description.strip()
    task.category = payload.category
    task.conditions = payload.conditions.strip()
    task.points = payload.points
    task.deadline = payload.deadline
    task.is_one_time = payload.is_one_time
    task.requires_photo = payload.requires_photo
    task.verification_mode = payload.verification_mode
    if payload.poll_questions is not None:
        task.poll_questions_json = json.dumps([q.model_dump() for q in payload.poll_questions], ensure_ascii=False)
    if payload.offline_codes is not None:
        task.offline_codes_json = json.dumps(
            [{"code": c.strip().upper(), "used_by": None} for c in payload.offline_codes if c.strip()],
            ensure_ascii=False,
        )
    task.status = "pending_moderation"
    task.moderation_comment = None
    task.auto_moderated = False

    precheck = run_task_premoderation(db, task)
    task.ai_precheck_json = json.dumps(precheck, ensure_ascii=False)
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
    if task.status != "approved":
        raise HTTPException(status_code=400, detail="Задание не прошло модерацию и недоступно для выполнения")

    photo_path = None
    photo_hash = None
    if photo and photo.filename:
        raw_bytes = await photo.read()
        if raw_bytes:
            photo_hash = hashlib.sha256(raw_bytes).hexdigest()
            ext = Path(photo.filename).suffix.lower() or ".jpg"
            safe_name = f"sub_{task_id}_{resident_id}_{secrets.token_hex(4)}{ext}"
            target = UPLOADS_DIR / safe_name
            target.write_bytes(raw_bytes)
            photo_path = str(target)

    parsed_poll = None
    if poll_answers:
        try:
            parsed_poll = json.loads(poll_answers)
        except json.JSONDecodeError:
            raise HTTPException(status_code=400, detail="Некорректный JSON ответов опроса")

    verification = run_submission_verification(
        db=db,
        task=task,
        resident_id=resident_id,
        report_text=report_text,
        photo_path=photo_path,
        photo_hash=photo_hash,
        poll_answers=parsed_poll,
        submitted_code=submitted_code,
    )

    sub = Submission(
        task_id=task.id,
        resident_id=resident_id,
        report_text=report_text.strip(),
        photo_path=photo_path,
        photo_hash=photo_hash,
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
    db: Session = Depends(get_db),
):
    query = db.query(Submission)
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
    if payload.decision not in ("approved", "needs_revision", "rejected"):
        raise HTTPException(status_code=400, detail="Допустимые решения: approved, needs_revision, rejected")
    if payload.decision in ("needs_revision", "rejected") and not payload.comment.strip():
        raise HTTPException(status_code=400, detail="При возврате или отклонении укажите причину")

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
    if reward.stock <= 0:
        raise HTTPException(status_code=400, detail="Награда закончилась, списание баллов не выполнено.")
    if user.points_balance < reward.cost_points:
        raise HTTPException(
            status_code=400,
            detail=f"Недостаточно баллов: нужно {reward.cost_points}, доступно {user.points_balance}.",
        )

    promo_code = f"{reward.promo_prefix}-{secrets.token_hex(2).upper()}"
    qr_payload = f"MYKZN:REWARD:{reward.id}:{promo_code}:USER:{user.id}"

    user.points_balance -= reward.cost_points
    reward.stock -= 1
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
    auto_moderated_tasks = db.query(Task).filter(Task.auto_moderated.is_(True)).count()

    total_subs = db.query(Submission).count()
    auto_subs = db.query(Submission).filter(Submission.auto_processed.is_(True)).count()
    escalated_subs = db.query(Submission).filter(Submission.status == "escalated_moderator").count()
    pending_org_subs = db.query(Submission).filter(Submission.status == "pending_organizer").count()
    duplicates_caught = db.query(Submission).filter(Submission.duplicate_flag.is_(True)).count()

    automation_rate = round((auto_subs / total_subs) * 100) if total_subs > 0 else 0
    return {
        "total_tasks": total_tasks,
        "pending_tasks": pending_tasks,
        "auto_moderated_tasks": auto_moderated_tasks,
        "total_submissions": total_subs,
        "auto_processed_submissions": auto_subs,
        "automation_rate_percent": automation_rate,
        "escalated_submissions": escalated_subs,
        "pending_organizer_submissions": pending_org_subs,
        "duplicates_caught": duplicates_caught,
        "auto_approve_safe_tasks": _get_auto_approve_enabled(db),
    }


@app.patch("/api/settings/auto-approve")
def toggle_auto_approve(payload: AutoApproveSettingRequest, db: Session = Depends(get_db)):
    setting = db.query(PlatformSetting).filter(PlatformSetting.key == "auto_approve_safe_tasks").first()
    if not setting:
        setting = PlatformSetting(key="auto_approve_safe_tasks", value="false")
        db.add(setting)
    setting.value = "true" if payload.enabled else "false"
    db.commit()
    return {"auto_approve_safe_tasks": payload.enabled}


@app.post("/api/demo/reset")
def reset_demo_data(db: Session = Depends(get_db)):
    seed_database(db, force_reset=True)
    return {"status": "reset_ok"}

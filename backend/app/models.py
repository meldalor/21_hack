from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    and_,
)
from sqlalchemy.orm import relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    role = Column(String(32), nullable=False)  # resident | organizer | moderator
    department = Column(String(160), nullable=True)
    points_balance = Column(Integer, default=0, nullable=False)


class Task(Base):
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True)
    organizer_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=False, default="")
    category = Column(String(64), nullable=False, default="subbotnik")

    # Место и время
    location_type = Column(String(16), nullable=False, default="online")  # address | multi | online
    address_raw = Column(String(300), nullable=True)
    address_normalized = Column(String(300), nullable=True)
    address_verified_source = Column(String(32), nullable=True)  # demo_directory | external
    location_zone = Column(Text, nullable=True)
    coordinates_json = Column(Text, nullable=True)  # JSON list of {lat, lng, label}

    schedule_mode = Column(String(16), nullable=False, default="flexible")  # flexible | fixed
    event_start_at = Column(String(32), nullable=True)
    event_end_at = Column(String(32), nullable=True)
    report_deadline_at = Column(String(32), nullable=True)
    deadline = Column(String(32), nullable=False)
    duration_minutes = Column(Integer, nullable=True)
    max_participants = Column(Integer, nullable=True)

    # Порядок выполнения и критерии
    steps_instructions = Column(Text, nullable=False, default="")
    training_material = Column(Text, nullable=True)
    conditions = Column(Text, nullable=False)
    criteria_json = Column(Text, nullable=True)

    # Подтверждение и баллы
    points = Column(Integer, nullable=False)
    is_one_time = Column(Boolean, default=True, nullable=False)
    requires_photo = Column(Boolean, default=False, nullable=False)
    photo_requirement_note = Column(Text, nullable=True)
    verification_mode = Column(String(32), nullable=False, default="manual")  # manual | poll | code | ai_assist
    poll_questions_json = Column(Text, nullable=True)
    offline_codes_json = Column(Text, nullable=True)

    # Дополнительно
    participant_note = Column(Text, nullable=True)

    # Модерация
    status = Column(String(32), nullable=False, default="pending_moderation")  # pending_moderation | approved | rejected
    moderation_comment = Column(Text, nullable=True)
    ai_precheck_json = Column(Text, nullable=True)
    auto_moderated = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    organizer = relationship("User", foreign_keys=[organizer_id])


class TaskParticipation(Base):
    __tablename__ = "task_participations"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id"), nullable=False, index=True)
    resident_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    status = Column(String(32), nullable=False, default="in_progress")  # in_progress | cancelled
    started_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    task = relationship("Task", foreign_keys=[task_id])
    resident = relationship("User", foreign_keys=[resident_id])

    __table_args__ = (
        UniqueConstraint("resident_id", "task_id", name="uq_resident_task_participation"),
    )


class Submission(Base):
    __tablename__ = "submissions"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id"), nullable=False, index=True)
    resident_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    report_text = Column(Text, nullable=False, default="")
    photo_path = Column(String(300), nullable=True)
    photo_hash = Column(String(64), nullable=True, index=True)
    photo_phash = Column(String(16), nullable=True, index=True)
    poll_answers_json = Column(Text, nullable=True)
    submitted_code = Column(String(64), nullable=True)
    status = Column(
        String(32), nullable=False, default="pending_organizer"
    )  # pending_organizer | needs_revision | escalated_moderator | approved | rejected
    reviewer_comment = Column(Text, nullable=True)
    ai_verdict = Column(String(32), nullable=True)
    ai_confidence = Column(Float, nullable=True)
    ai_summary = Column(Text, nullable=True)
    ai_trace_json = Column(Text, nullable=True)
    auto_processed = Column(Boolean, default=False, nullable=False)
    duplicate_flag = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    task = relationship("Task", foreign_keys=[task_id])
    resident = relationship("User", foreign_keys=[resident_id])


class PointTransaction(Base):
    __tablename__ = "point_transactions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id"), nullable=True, index=True)
    reward_id = Column(Integer, ForeignKey("rewards.id"), nullable=True)
    delta = Column(Integer, nullable=False)
    reason = Column(String(255), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (
        Index(
            "uq_one_time_task_award",
            "user_id",
            "task_id",
            unique=True,
            sqlite_where=and_(task_id.isnot(None), delta > 0),
        ),
    )


class Reward(Base):
    __tablename__ = "rewards"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    partner_name = Column(String(160), nullable=False)
    description = Column(Text, nullable=False, default="")
    cost_points = Column(Integer, nullable=False)
    stock = Column(Integer, nullable=False, default=1)
    promo_prefix = Column(String(32), nullable=False, default="KZN")
    category = Column(String(64), nullable=False, default="discount")


class UserReward(Base):
    __tablename__ = "user_rewards"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    reward_id = Column(Integer, ForeignKey("rewards.id"), nullable=False)
    promo_code = Column(String(64), nullable=False, unique=True)
    qr_payload = Column(String(255), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    reward = relationship("Reward", foreign_keys=[reward_id])


class PlatformSetting(Base):
    __tablename__ = "platform_settings"

    key = Column(String(64), primary_key=True)
    value = Column(String(255), nullable=False)

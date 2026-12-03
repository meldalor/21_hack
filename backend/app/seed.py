import json
from sqlalchemy.orm import Session

from app.models import (
    PlatformSetting,
    PointTransaction,
    Reward,
    Submission,
    Task,
    User,
    UserReward,
)


def seed_database(db: Session, force_reset: bool = False) -> None:
    if force_reset:
        db.query(UserReward).delete()
        db.query(PointTransaction).delete()
        db.query(Submission).delete()
        db.query(Task).delete()
        db.query(Reward).delete()
        db.query(User).delete()
        db.query(PlatformSetting).delete()
        db.commit()

    if db.query(User).count() > 0:
        return

    resident = User(
        id=1,
        name="Айрат Сафин",
        role="resident",
        department="Житель Казани (Вахитовский район)",
        points_balance=0,
    )
    organizer = User(
        id=2,
        name="Дирекция парков и скверов",
        role="organizer",
        department="Комитет внешнего благоустройства г. Казани",
        points_balance=0,
    )
    moderator = User(
        id=3,
        name="Оператор «Моя Казань»",
        role="moderator",
        department="Мэрия Казани · Центр модерации",
        points_balance=0,
    )
    db.add_all([resident, organizer, moderator])

    setting = PlatformSetting(key="auto_approve_safe_tasks", value="false")
    db.add(setting)

    poll_questions = [
        {
            "id": "q1",
            "question": "Какой участок набережной Казанки вы посещаете чаще всего?",
            "options": ["Кремлёвская набережная", "Парк Урам", "У Центра семьи «Казан»", "Набережная у озера Кабан"],
        },
        {
            "id": "q2",
            "question": "Чего больше всего не хватает для комфортных прогулок?",
            "options": ["Освещение и навигация", "Точки с питьевой водой и скамейки", "Велодорожки и парковки", "Детские и спортивные зоны"],
        },
        {
            "id": "q3",
            "question": "Оцените текущее состояние благоустройства от 1 до 5",
            "options": ["5 — отлично", "4 — хорошо", "3 — удовлетворительно", "2 — требует доработки"],
        },
    ]

    offline_codes = [
        {"code": "KZN-RUN-101", "used_by": None},
        {"code": "KZN-RUN-102", "used_by": None},
        {"code": "KZN-RUN-103", "used_by": None},
    ]

    task_subbotnik = Task(
        id=1,
        organizer_id=2,
        title="Субботник в парке имени Горького",
        description="Совместная уборка центральной аллеи и зелёной зоны парка. Инвентарь и перчатки выдаются на точке сбора у главного входа.",
        category="subbotnik",
        conditions="Примите участие в уборке не менее 1 часа, прикрепите фотографию участка и коротко опишите выполненную работу (от 20 символов).",
        points=25,
        deadline="2026-12-20",
        is_one_time=True,
        requires_photo=False,
        verification_mode="manual",
        status="approved",
        moderation_comment="Согласовано: критерии понятные, баллы соответствуют тарифу.",
        ai_precheck_json=json.dumps(
            {
                "verdict": "approve",
                "confidence": 0.94,
                "risk_level": "low",
                "summary": "Заявка полная, дублей не найдено, критерии проверки измеримы.",
                "issues": [],
                "suggested_comment": "Можно согласовать без доработок.",
                "source": "seed",
                "trace": [
                    {"step": 1, "tool": "check_required_fields", "status": "ok", "detail": "Все обязательные поля заполнены, 25 баллов в допустимом диапазоне."},
                    {"step": 2, "tool": "check_duplicate_tasks", "status": "ok", "detail": "Дубликатов среди активных заданий не обнаружено."},
                    {"step": 3, "tool": "policy_and_clarity_audit", "status": "ok", "detail": "Критерии подтверждения понятны, рекламы и ПДн нет."},
                ],
            },
            ensure_ascii=False,
        ),
    )

    task_poll = Task(
        id=2,
        organizer_id=2,
        title="Опрос: благоустройство набережной Казанки",
        description="Помогите определить приоритеты развития общественных пространств у воды на 2027 год.",
        category="poll",
        conditions="Ответьте на все 3 вопроса встроенного мини-опроса. Подтверждение и начисление баллов происходит автоматически.",
        points=5,
        deadline="2026-12-25",
        is_one_time=True,
        requires_photo=False,
        verification_mode="poll",
        poll_questions_json=json.dumps(poll_questions, ensure_ascii=False),
        status="approved",
        moderation_comment="Согласовано: автоматическое подтверждение мини-опроса.",
        ai_precheck_json=json.dumps(
            {
                "verdict": "approve",
                "confidence": 0.98,
                "risk_level": "low",
                "summary": "Встроенный мини-опрос (3 вопроса), автоподтверждение без нагрузки на модератора.",
                "issues": [],
                "suggested_comment": "Рекомендовано к публикации.",
                "source": "seed",
                "trace": [
                    {"step": 1, "tool": "check_required_fields", "status": "ok", "detail": "Заданы 3 вопроса опроса, 5 баллов."},
                    {"step": 2, "tool": "check_duplicate_tasks", "status": "ok", "detail": "Дублей не найдено."},
                    {"step": 3, "tool": "policy_and_clarity_audit", "status": "ok", "detail": "Цифровое подтверждение работает автоматически."},
                ],
            },
            ensure_ascii=False,
        ),
    )

    task_pending = Task(
        id=3,
        organizer_id=2,
        title="Волонтёрство на городском забеге у Центра семьи «Казан»",
        description="Помощь на пунктах питания и навигации участников зимнего городского забега.",
        category="volunteering",
        conditions="Получите персональный одноразовый код у координатора на площадке и введите его в приложении.",
        points=30,
        deadline="2026-12-28",
        is_one_time=True,
        requires_photo=False,
        verification_mode="code",
        offline_codes_json=json.dumps(offline_codes, ensure_ascii=False),
        status="pending_moderation",
        moderation_comment=None,
        ai_precheck_json=json.dumps(
            {
                "verdict": "approve",
                "confidence": 0.92,
                "risk_level": "low",
                "summary": "Новая заявка прошла автопроверку: задано 3 одноразовых кода, дублей нет, условия прозрачны.",
                "issues": [],
                "suggested_comment": "Рекомендуется согласовать: подтверждение по одноразовым кодам исключает ручную проверку отчётов.",
                "source": "agent_precheck",
                "trace": [
                    {"step": 1, "tool": "check_required_fields", "status": "ok", "detail": "Все обязательные поля и 3 одноразовых кода (KZN-RUN-101..103) заданы."},
                    {"step": 2, "tool": "check_duplicate_tasks", "status": "ok", "detail": "Совпадений с существующими заданиями не обнаружено."},
                    {"step": 3, "tool": "policy_and_clarity_audit", "status": "ok", "detail": "Низкий риск ручной нагрузки, критерии подтверждения однозначны."},
                ],
            },
            ensure_ascii=False,
        ),
    )

    task_ai_park = Task(
        id=4,
        organizer_id=2,
        title="Проверка освещения и состояния скамеек во дворе",
        description="Осмотрите детскую площадку или пешеходную дорожку рядом с домом и опишите, есть ли неисправности фонарей или скамеек.",
        category="monitoring",
        conditions="Напишите подробный отчёт (от 25 символов): укажите локацию/ориентир, состояние освещения и скамеек. Отчёт проверяет ИИ-агент.",
        points=15,
        deadline="2026-12-30",
        is_one_time=True,
        requires_photo=False,
        verification_mode="ai_assist",
        status="approved",
        moderation_comment="Согласовано с ИИ-автопроверкой отчётов.",
        ai_precheck_json=json.dumps(
            {
                "verdict": "approve",
                "confidence": 0.95,
                "risk_level": "low",
                "summary": "Чёткие критерии для ИИ-верификации отчёта.",
                "issues": [],
                "suggested_comment": "Одобрено для публикации.",
                "source": "seed",
                "trace": [
                    {"step": 1, "tool": "check_required_fields", "status": "ok", "detail": "Поля заполнены, 15 баллов."},
                    {"step": 2, "tool": "check_duplicate_tasks", "status": "ok", "detail": "Дублей не найдено."},
                    {"step": 3, "tool": "policy_and_clarity_audit", "status": "ok", "detail": "Критерии измеримы и подходят под ИИ-предпроверку."},
                ],
            },
            ensure_ascii=False,
        ),
    )

    db.add_all([task_subbotnik, task_poll, task_pending, task_ai_park])

    rewards = [
        Reward(
            id=1,
            title="Скидка 20% в кофейне на ул. Баумана",
            partner_name="Кофейня «Тюбетей Coffee»",
            description="Действует на любой напиток и выпечку при предъявлении промокода или QR-сертификата.",
            cost_points=25,
            stock=5,
            promo_prefix="KZN-BAUMAN",
            category="discount",
        ),
        Reward(
            id=2,
            title="Билет в Национальный музей РТ",
            partner_name="Национальный музей Республики Татарстан",
            description="Бесплатный входной билет на основную экспозицию для одного посетителя.",
            cost_points=40,
            stock=3,
            promo_prefix="KZN-MUSEUM",
            category="ticket",
        ),
        Reward(
            id=3,
            title="Лимитированный шоппер «Моя Казань»",
            partner_name="Мэрия Казани · Сувенирный фонд",
            description="Эко-шоппер с городской символикой. Временно закончился (для проверки отказа при stock = 0).",
            cost_points=10,
            stock=0,
            promo_prefix="KZN-MERCH",
            category="merch",
        ),
    ]
    db.add_all(rewards)
    db.commit()

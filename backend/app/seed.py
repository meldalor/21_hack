import json
from sqlalchemy.orm import Session

from app.models import (
    PlatformSetting,
    PointTransaction,
    Reward,
    Submission,
    Task,
    TaskParticipation,
    User,
    UserReward,
)
from app.seed_organizers import seed_organizer_examples


_SHOPPER_DESCRIPTION = "Многоразовая сумка с городской символикой."


def _seed_shop_rewards(db: Session) -> None:
    offers = [
        Reward(
            title="Открытка «Казань»",
            partner_name="Городская сувенирная лавка",
            description="Печатная открытка с видом на Кремль и набережную.",
            cost_points=5,
            stock=20,
            promo_prefix="KZN-POSTCARD",
            category="postcard",
        ),
        Reward(
            title="Значок «Силуэт Казани»",
            partner_name="Городская сувенирная лавка",
            description="Металлический значок на рюкзак или куртку.",
            cost_points=15,
            stock=12,
            promo_prefix="KZN-PIN",
            category="badge",
        ),
        Reward(
            title="Блокнот «Казанские улицы»",
            partner_name="Городская сувенирная лавка",
            description="Небольшой блокнот в точку с иллюстрацией Казани на обложке.",
            cost_points=30,
            stock=8,
            promo_prefix="KZN-NOTEBOOK",
            category="stationery",
        ),
        Reward(
            title="Термокружка «Казань»",
            partner_name="Городская сувенирная лавка",
            description="Термокружка на 350 мл с крышкой для прогулок по городу.",
            cost_points=60,
            stock=4,
            promo_prefix="KZN-THERMO",
            category="drinkware",
        ),
    ]
    existing = {reward.promo_prefix: reward for reward in db.query(Reward).all()}
    shopper = existing.get("KZN-MERCH")
    if shopper and shopper.description == "Эко-шоппер с городской символикой. Временно закончился (для проверки отказа при stock = 0).":
        shopper.description = _SHOPPER_DESCRIPTION
    db.add_all(offer for offer in offers if offer.promo_prefix not in existing)


def seed_database(db: Session, force_reset: bool = False) -> None:
    if force_reset:
        db.query(UserReward).delete()
        db.query(PointTransaction).delete()
        db.query(Submission).delete()
        db.query(TaskParticipation).delete()
        db.query(Task).delete()
        db.query(Reward).delete()
        db.query(User).delete()
        db.query(PlatformSetting).delete()
        db.commit()

    if db.query(User).count() > 0:
        seed_organizer_examples(db)
        _seed_shop_rewards(db)
        db.commit()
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
    resident_second = User(
        id=4,
        name="Динара Валиева",
        role="resident",
        department="Житель Казани (Ново-Савиновский район)",
        points_balance=0,
    )
    db.add_all([resident, organizer, moderator, resident_second])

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

    subbotnik_criteria = [
        "Участие в уборке территории парка не менее 1 часа",
        "В отчёте указан участок парка и описан результат уборки (от 20 символов)",
        "Отчёт возвращается при формальной отписке или повторной отправке чужого фото",
    ]
    task_subbotnik = Task(
        id=1,
        organizer_id=2,
        title="Субботник в парке имени Горького",
        description="Совместная уборка центральной аллеи и зелёной зоны парка имени Горького для подготовки территории к зимнему сезону.",
        category="subbotnik",
        location_type="address",
        address_raw="Парк имени Горького (ул. Николая Ершова, 5)",
        address_normalized="г. Казань, ул. Николая Ершова, д. 5 (ЦПКиО им. Горького)",
        address_verified_source="demo_directory",
        location_zone=None,
        coordinates_json=json.dumps(
            [{"lat": 55.7976, "lng": 49.1511, "label": "Парк имени Горького (ул. Николая Ершова, 5)"}],
            ensure_ascii=False,
        ),
        schedule_mode="fixed",
        event_start_at="2026-12-20T10:00+03:00",
        event_end_at="2026-12-20T11:30+03:00",
        report_deadline_at="2026-12-20T20:00+03:00",
        deadline="2026-12-20",
        duration_minutes=60,
        max_participants=80,
        steps_instructions="1. Подойдите к главному входу парка в 10:00 и получите инвентарь.\n2. Примите участие в уборке закреплённого участка аллеи.\n3. После завершения отправьте короткий отчёт (при желании прикрепите фото участка).",
        training_material="Памятка волонтёра благоустройства: разделяйте ветки и бытовой мусор в разные мешки.",
        conditions="; ".join(subbotnik_criteria),
        criteria_json=json.dumps(subbotnik_criteria, ensure_ascii=False),
        points=25,
        is_one_time=True,
        requires_photo=False,
        photo_requirement_note="На снимке должен быть виден убранный участок аллеи или собранные мешки.",
        verification_mode="manual",
        participant_note="Перчатки и мешки выдаются на месте. Надевайте тёплую удобную обувь, вход со стороны ул. Ершова.",
        status="approved",
        moderation_comment="Согласовано: критерии понятные, баллы соответствуют тарифу.",
        ai_precheck_json=json.dumps(
            {
                "verdict": "approve",
                "confidence": 0.94,
                "risk_level": "low",
                "summary": "Заявка полная, адрес подтверждён, дублей не найдено, критерии проверки измеримы.",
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

    poll_criteria = [
        "Заполнены ответы на все 3 обязательных вопроса встроенного мини-опроса",
        "Простой переход на страницу без отправки ответов не засчитывается",
    ]
    task_poll = Task(
        id=2,
        organizer_id=2,
        title="Опрос: благоустройство набережной Казанки",
        description="Сбор предложений жителей Казани по приоритетам развития общественных пространств у воды на 2027 год.",
        category="poll",
        location_type="online",
        address_raw=None,
        address_normalized=None,
        address_verified_source=None,
        location_zone=None,
        coordinates_json="[]",
        schedule_mode="flexible",
        event_start_at=None,
        event_end_at=None,
        report_deadline_at="2026-12-25T23:59+03:00",
        deadline="2026-12-25",
        duration_minutes=5,
        max_participants=None,
        steps_instructions="1. Откройте форму встроенного мини-опроса.\n2. Выберите варианты ответа по каждому из 3 вопросов.\n3. Нажмите «Отправить на проверку» — баллы начислятся автоматически.",
        training_material=None,
        conditions="; ".join(poll_criteria),
        criteria_json=json.dumps(poll_criteria, ensure_ascii=False),
        points=5,
        is_one_time=True,
        requires_photo=False,
        verification_mode="poll",
        poll_questions_json=json.dumps(poll_questions, ensure_ascii=False),
        participant_note=None,
        status="approved",
        moderation_comment="Согласовано: автоматическое подтверждение мини-опроса.",
        ai_precheck_json=json.dumps(
            {
                "verdict": "approve",
                "confidence": 0.98,
                "risk_level": "low",
                "summary": "Онлайн мини-опрос (3 вопроса), автоподтверждение без нагрузки на модератора.",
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

    volunteering_criteria = [
        "Очное участие на пункте навигации или питания забега",
        "Ввод персонального одноразового кода от координатора площадки",
        "Повторное использование уже погашенного кода отклоняется автоматически",
    ]
    task_pending = Task(
        id=3,
        organizer_id=2,
        title="Волонтёрство на городском забеге у Центра семьи «Казан»",
        description="Помощь в навигации участников и работе точек с горячим чаем на зимнем городском забеге.",
        category="volunteering",
        location_type="address",
        address_raw="Центр семьи «Казан» (ул. Сибгата Хакима, 4)",
        address_normalized="г. Казань, ул. Сибгата Хакима, д. 4 (Центр семьи «Казан»)",
        address_verified_source="demo_directory",
        location_zone=None,
        coordinates_json=json.dumps(
            [{"lat": 55.8128, "lng": 49.1086, "label": "Центр семьи «Казан» (ул. Сибгата Хакима, 4)"}],
            ensure_ascii=False,
        ),
        schedule_mode="fixed",
        event_start_at="2026-12-28T09:00+03:00",
        event_end_at="2026-12-28T13:00+03:00",
        report_deadline_at="2026-12-28T21:00+03:00",
        deadline="2026-12-28",
        duration_minutes=180,
        max_participants=40,
        steps_instructions="1. Подойдите к штабу волонтёров у главного входа в 09:00.\n2. Пройдите короткий инструктаж и отработайте смену на точке.\n3. Получите одноразовый код у координатора и введите его в карточке задания.",
        training_material="Инструктаж волонтёров проводится на месте за 15 минут до старта.",
        conditions="; ".join(volunteering_criteria),
        criteria_json=json.dumps(volunteering_criteria, ensure_ascii=False),
        points=30,
        is_one_time=True,
        requires_photo=False,
        verification_mode="code",
        offline_codes_json=json.dumps(offline_codes, ensure_ascii=False),
        participant_note="На площадке организован пункт обогрева и горячий чай для волонтёров.",
        status="pending_moderation",
        moderation_comment=None,
        ai_precheck_json=json.dumps(
            {
                "verdict": "approve",
                "confidence": 0.92,
                "risk_level": "low",
                "summary": "Новая заявка прошла автопроверку: адрес подтверждён, заданы 3 одноразовых кода, дублей нет.",
                "issues": [],
                "suggested_comment": "Рекомендуется согласовать: подтверждение по одноразовым кодам исключает ручную проверку отчётов.",
                "source": "agent_precheck",
                "trace": [
                    {"step": 1, "tool": "check_required_fields", "status": "ok", "detail": "Все обязательные поля и 3 одноразовых кода (KZN-RUN-101..103) заданы."},
                    {"step": 2, "tool": "check_duplicate_tasks", "status": "ok", "detail": "Совпадений с существующими заданиями не обнаружено."},
                    {
                        "step": 3,
                        "tool": "policy_and_clarity_audit",
                        "status": "ok",
                        "detail": "Низкий риск ручной нагрузки, критерии подтверждения однозначны.",
                        "checks": [
                            {"label": "Критерии проверки", "status": "pass", "detail": "Очное участие и одноразовый код однозначно проверяются системой."},
                            {"label": "Соразмерность баллов", "status": "pass", "detail": "Награда 30 б. соразмерна 3-часовому очному волонтёрству."},
                            {"label": "Согласованность и регламент", "status": "pass", "detail": "Противоречий, рекламы и запроса ПДн не выявлено."},
                        ],
                    },
                ],
            },
            ensure_ascii=False,
        ),
    )

    ai_criteria = [
        "Указана конкретная локация или ориентир в Казани",
        "Описано состояние фонарей и скамеек на участке (от 25 символов)",
        "Формальные отписки и дубли возвращаются автоматически",
    ]
    task_ai_park = Task(
        id=4,
        organizer_id=2,
        title="Проверка освещения и состояния скамеек во дворе",
        description="Городской мониторинг состояния уличного освещения и малых архитектурных форм в жилых кварталах Казани.",
        category="monitoring",
        location_type="multi",
        address_raw=None,
        address_normalized=None,
        address_verified_source=None,
        location_zone="Любая детская площадка, сквер или пешеходная дорожка в пределах Казани",
        coordinates_json="[]",
        schedule_mode="flexible",
        event_start_at=None,
        event_end_at=None,
        report_deadline_at="2026-12-30T22:00+03:00",
        deadline="2026-12-30",
        duration_minutes=15,
        max_participants=None,
        steps_instructions="1. Осмотрите фонари и скамейки в своём дворе или ближайшем сквере в вечернее время.\n2. Зафиксируйте адрес/ориентир и наличие неисправностей.\n3. Отправьте подробный текстовый отчёт для проверки ИИ-агентом.",
        training_material=None,
        conditions="; ".join(ai_criteria),
        criteria_json=json.dumps(ai_criteria, ensure_ascii=False),
        points=15,
        is_one_time=True,
        requires_photo=False,
        verification_mode="ai_assist",
        participant_note="Не подходите близко к повреждённым проводам — просто укажите ориентир в отчёте.",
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

    metro_criteria = [
        "Указана станция метро Казани («Кремлёвская» или «Площадь Тукая»)",
        "Описана работа нового турникета при оплате картой",
        "Отчёт возвращается при формальной отписке без деталей",
    ]
    task_metro = Task(
        id=5,
        organizer_id=2,
        title="Протестируйте новые турникеты в метро Казани",
        description="Оценка скорости срабатывания и удобства прохода через обновлённые турникеты на центральных станциях Казанского метрополитена.",
        category="monitoring",
        location_type="multi",
        address_raw=None,
        address_normalized=None,
        address_verified_source=None,
        location_zone="Станции метро «Кремлёвская» и «Площадь Тукая» (турникеты нового поколения)",
        coordinates_json=json.dumps(
            [
                {"lat": 55.7959, "lng": 49.1066, "label": "Станция метро «Кремлёвская»"},
                {"lat": 55.7870, "lng": 49.1221, "label": "Станция метро «Площадь Тукая»"},
            ],
            ensure_ascii=False,
        ),
        schedule_mode="flexible",
        event_start_at=None,
        event_end_at=None,
        report_deadline_at="2026-12-29T21:00+03:00",
        deadline="2026-12-29",
        duration_minutes=15,
        max_participants=150,
        steps_instructions="1. Подойдите к новым турникетам на станции «Кремлёвская» или «Площадь Тукая».\n2. Оплатите проезд банковской или транспортной картой.\n3. Опишите в отчёте скорость срабатывания и удобство индикации.",
        training_material="Новые турникеты отмечены зелёной подсветкой считывателя. Прикладывайте карту на 1 секунду.",
        conditions="; ".join(metro_criteria),
        criteria_json=json.dumps(metro_criteria, ensure_ascii=False),
        points=20,
        is_one_time=True,
        requires_photo=False,
        verification_mode="manual",
        participant_note="Рекомендуем проходить вне утреннего и вечернего часа пик.",
        status="approved",
        moderation_comment="Согласовано: указаны точки станций метро и понятные критерии.",
        ai_precheck_json=json.dumps(
            {
                "verdict": "approve",
                "confidence": 0.96,
                "risk_level": "low",
                "summary": "Понятные критерии, указаны координаты станций, дублей нет.",
                "issues": [],
                "suggested_comment": "Можно публиковать.",
                "source": "seed",
                "trace": [
                    {"step": 1, "tool": "check_required_fields", "status": "ok", "detail": "Заданы 2 точки метро, 20 баллов."},
                    {"step": 2, "tool": "check_duplicate_tasks", "status": "ok", "detail": "Дублей не найдено."},
                    {"step": 3, "tool": "policy_and_clarity_audit", "status": "ok", "detail": "Критерии измеримы и понятны."},
                ],
            },
            ensure_ascii=False,
        ),
    )

    db.add_all([task_subbotnik, task_poll, task_pending, task_ai_park, task_metro])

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
            description=_SHOPPER_DESCRIPTION,
            cost_points=10,
            stock=0,
            promo_prefix="KZN-MERCH",
            category="merch",
        ),
    ]
    db.add_all(rewards)
    seed_organizer_examples(db)
    _seed_shop_rewards(db)
    db.commit()

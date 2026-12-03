import json
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.addresses import KAZAN_DEMO_ADDRESSES
from app.models import PointTransaction, PlatformSetting, Submission, Task, TaskParticipation, User


_SEED_KEY = "organizer_demo_scenarios_v1"
_RESIDENT_BALANCES_SEED_KEY = "demo_resident_balances_v1"
KAZAN_TZ = timezone(timedelta(hours=3))
_SCHOOL_ADDRESS = "Казань, Спартаковская улица, 2 к2"
_PARK_GORKY_ADDRESS = "г. Казань, ул. Николая Ершова, д. 5 (ЦПКиО им. Горького)"
_PARK_GORKY_COORDS = {"lat": 55.7976, "lng": 49.1511, "label": "Парк имени Горького (ул. Николая Ершова, 5)"}


# ---------- общие помощники (используются и в app/seed.py) ----------

def kazan_date(offset_days: int) -> str:
    return (datetime.now(KAZAN_TZ).date() + timedelta(days=offset_days)).isoformat()


def at(offset_days: int, hhmm: str) -> str:
    return f"{kazan_date(offset_days)}T{hhmm}+03:00"


def codes_json(prefix: str, count: int, start: int = 101) -> str:
    return json.dumps(
        [{"code": f"{prefix}-{start + i}", "used_by": None} for i in range(count)],
        ensure_ascii=False,
    )


def build_precheck(
    summary: str,
    details: tuple[str, str, str],
    confidence: float = 0.95,
    comment: str = "Можно согласовать без доработок.",
    source: str = "seed",
    checks: list[dict[str, str]] | None = None,
) -> str:
    tools = ("check_required_fields", "check_duplicate_tasks", "policy_and_clarity_audit")
    audit_checks = checks or [
        {"label": "Критерии проверки", "status": "pass", "detail": "Критерии измеримы и понятны участнику."},
        {"label": "Соразмерность баллов", "status": "pass", "detail": "Награда соразмерна формату и объёму задания."},
        {"label": "Согласованность и регламент", "status": "pass", "detail": details[2]},
    ]
    trace = []
    for i, (tool, detail) in enumerate(zip(tools, details), start=1):
        step: dict[str, object] = {"step": i, "tool": tool, "status": "ok", "detail": detail}
        if tool == "policy_and_clarity_audit":
            step["checks"] = audit_checks
        trace.append(step)
    return json.dumps(
        {
            "verdict": "approve",
            "confidence": confidence,
            "risk_level": "low",
            "summary": summary,
            "issues": [],
            "suggested_comment": comment,
            "source": source,
            "trace": trace,
        },
        ensure_ascii=False,
    )


def make_task(organizer: User, deadline_offset: int, criteria: list[str], **fields) -> Task:
    deadline = kazan_date(deadline_offset)
    return Task(
        organizer=organizer,
        deadline=deadline,
        report_deadline_at=f"{deadline}T20:00+03:00",
        conditions="; ".join(criteria),
        criteria_json=json.dumps(criteria, ensure_ascii=False),
        **fields,
    )


# ---------- внутренние помощники ----------

def _demo_user(db: Session, name: str, role: str, department: str, points_balance: int = 0) -> User:
    user = db.query(User).filter_by(name=name, role=role).first()
    if user is None:
        user = User(name=name, role=role, department=department, points_balance=points_balance)
        db.add(user)
    return user


def _ensure_demo_residents(db: Session) -> dict[str, User]:
    db.flush()
    residents = {
        "Айрат Сафин": _demo_user(
            db, "Айрат Сафин", "resident", "Житель Казани (Вахитовский район)", points_balance=0
        ),
        "Динара Валиева": _demo_user(
            db, "Динара Валиева", "resident", "Житель Казани (Ново-Савиновский район)", points_balance=10
        ),
        "Мария Кузнецова": _demo_user(
            db, "Мария Кузнецова", "resident", "Житель Казани (Приволжский район)", points_balance=20
        ),
    }

    max_balance = max((user.points_balance for user in db.query(User).filter_by(role="resident").all()), default=0)
    residents["Рустам Гарифуллин"] = _demo_user(
        db,
        "Рустам Гарифуллин",
        "resident",
        "Житель Казани (Советский район)",
        points_balance=max(30, max_balance + 10),
    )
    db.flush()

    if not db.get(PlatformSetting, _RESIDENT_BALANCES_SEED_KEY):
        resident_ids = [resident.id for resident in residents.values()]
        has_transactions = (
            db.query(PointTransaction.id)
            .filter(PointTransaction.user_id.in_(resident_ids))
            .first()
            is not None
        )
        if not has_transactions:
            for name, balance in (
                ("Айрат Сафин", 0),
                ("Динара Валиева", 10),
                ("Мария Кузнецова", 20),
                ("Рустам Гарифуллин", 30),
            ):
                residents[name].points_balance = balance
        db.add(PlatformSetting(key=_RESIDENT_BALANCES_SEED_KEY, value="true"))

    return residents


def _route_points() -> str:
    places = [
        place for place in KAZAN_DEMO_ADDRESSES
        if place["label"].startswith(("Кремлёвская набережная", "Экстрим-парк «Урам»"))
    ]
    return json.dumps(
        [
            {"label": place["normalized_address"], "lat": place["lat"], "lng": place["lng"]}
            for place in places
        ],
        ensure_ascii=False,
    )


def seed_organizer_examples(db: Session) -> None:
    school = _demo_user(db, "Школа 21", "organizer", "Казанский кампус")
    cycling = _demo_user(db, "Велобюро «Круг»", "organizer", "Городские веломаршруты")
    residents = _ensure_demo_residents(db)
    resident = residents["Мария Кузнецова"]

    if db.get(PlatformSetting, _SEED_KEY):
        return

    # ================= Школа 21 =================

    usability = make_task(
        school,
        6,
        [
            "Очное участие в тестировании на кампусе",
            "Введён личный код, который выдаёт студент-автор проекта после сессии",
            "Повторно использованный код отклоняется автоматически",
        ],
        title="Протестируйте проект студентов Школы 21 на кампусе",
        description="Студенты Школы 21 делают приложение для поиска городских остановок и маршрутов. Им нужны люди со стороны, которые никогда его не видели: вы пройдёте несколько простых сценариев, а авторы посмотрят, где возникают трудности.",
        category="event",
        location_type="address",
        address_raw=_SCHOOL_ADDRESS,
        address_normalized=_SCHOOL_ADDRESS,
        address_verified_source="external",
        coordinates_json=json.dumps([{"label": _SCHOOL_ADDRESS, "lat": 55.781963, "lng": 49.124879}], ensure_ascii=False),
        schedule_mode="fixed",
        event_start_at=at(6, "17:00"),
        event_end_at=at(6, "17:45"),
        duration_minutes=45,
        max_participants=12,
        steps_instructions="1. Приходите на кампус к 17:00, вас встретит студент-организатор.\n2. Выполните 3 коротких сценария: найти остановку, построить маршрут, сохранить его в избранное.\n3. Рассказывайте вслух, что вы делаете и что непонятно.\n4. После сессии получите личный код и введите его в карточке задания.",
        training_material="Разбираться в программировании не нужно. Проверяется приложение, а не вы: авторам важно знать, что показалось неудобным.",
        points=40,
        verification_mode="code",
        offline_codes_json=codes_json("S21-UX", 4),
        participant_note="Нужен свой смартфон. Вход на кампус по списку, паспорт брать не нужно.",
        status="pending_moderation",
        ai_precheck_json=build_precheck(
            "Заявка «Школы 21» прошла проверку: адрес кампуса подтверждён, заданы 4 одноразовых кода, дублей нет.",
            (
                "Поля, 3 критерия, адрес и 4 одноразовых кода (S21-UX-101..104) заданы корректно.",
                "Дубликатов среди существующих заданий не обнаружено.",
                "Формат, расписание и адрес согласованы, рекламы и запроса ПДн нет.",
            ),
            confidence=0.93,
            comment="Можно согласовать к публикации: подтверждение кодом снижает ручную нагрузку.",
            source="agent_precheck",
            checks=[
                {"label": "Критерии проверки", "status": "pass", "detail": "Очное тестирование и одноразовый код студента-автора однозначно проверяемы."},
                {"label": "Соразмерность баллов", "status": "pass", "detail": "Награда 40 б. соразмерна очной 45-минутной UX-сессии."},
                {"label": "Согласованность и регламент", "status": "pass", "detail": "Формат, расписание и адрес согласованы, рекламы и сбора ПДн нет."},
            ],
        ),
    )
    tour = make_task(
        school,
        10,
        [
            "Очное участие в экскурсии по кампусу",
            "В отзыве написано, что стало понятнее про формат обучения",
            "В отзыве назван хотя бы один вопрос, который остался неясным (от 25 символов)",
        ],
        title="Приходите на экскурсию по кампусу Школы 21 и оставьте отзыв",
        description="Школа 21 открывает кампус для всех желающих: можно посмотреть, как выглядит учебное пространство, и узнать, как устроено обучение без преподавателей. Нам нужен ваш взгляд со стороны, что было понятно, а что нет.",
        category="event",
        location_type="address",
        address_raw=_SCHOOL_ADDRESS,
        address_normalized=_SCHOOL_ADDRESS,
        address_verified_source="external",
        coordinates_json=json.dumps([{"label": _SCHOOL_ADDRESS, "lat": 55.781963, "lng": 49.124879}], ensure_ascii=False),
        schedule_mode="fixed",
        event_start_at=at(10, "12:00"),
        event_end_at=at(10, "13:00"),
        duration_minutes=60,
        max_participants=25,
        steps_instructions="1. Приходите на кампус к 12:00, отметьтесь при входе.\n2. Пройдите экскурсию: учебные зоны, зона для командной работы, рассказ о формате обучения.\n3. После экскурсии напишите короткий отзыв: что стало понятнее и что осталось неясным.",
        participant_note="Вход по списку, паспорт брать не нужно. Экскурсия подойдёт и тем, кто просто интересуется, как учатся в Школе 21.",
        points=20,
        verification_mode="manual",
        status="approved",
        moderation_comment="Согласовано: критерии понятные, участие подтверждается списком на входе.",
    )
    school_poll = make_task(
        school,
        12,
        [
            "Даны ответы на все 3 вопроса опроса",
            "Простой переход на страницу без ответов не засчитывается",
        ],
        title="Опрос: что вы знаете о Школе 21",
        description="Школа 21 хочет понять, насколько жителям Казани понятно, как здесь учатся и что мешает попробовать. Ответы помогут сделать понятнее информацию для тех, кто думает о поступлении.",
        category="poll",
        location_type="online",
        duration_minutes=3,
        steps_instructions="Ответьте на 3 вопроса мини-опроса и отправьте ответы. Баллы начисляются автоматически.",
        points=5,
        verification_mode="poll",
        poll_questions_json=json.dumps(
            [
                {
                    "id": "q1",
                    "question": "Слышали ли вы о Школе 21?",
                    "options": [
                        "Да, знаю, как устроено обучение",
                        "Слышал(а), но не знаю подробностей",
                        "Нет, слышу впервые",
                    ],
                },
                {
                    "id": "q2",
                    "question": "Что кажется главным барьером, чтобы попробовать?",
                    "options": [
                        "Непонятно, как проходит отбор",
                        "Нет времени на очное обучение",
                        "Кажется, что нужны навыки заранее",
                        "Не верится, что обучение бесплатное",
                    ],
                },
                {
                    "id": "q3",
                    "question": "Где вы чаще всего узнаёте об образовательных программах?",
                    "options": ["Социальные сети", "От знакомых", "В поисковиках", "На городских мероприятиях"],
                },
            ],
            ensure_ascii=False,
        ),
        status="approved",
        moderation_comment="Согласовано: автоматическое подтверждение мини-опроса.",
    )
    idea = make_task(
        school,
        16,
        [
            "Назван городской сервис или процесс, которым неудобно пользоваться",
            "Описано, что именно вызывает трудности",
            "Предложено, как это могло бы работать удобнее",
        ],
        title="Расскажите о городском сервисе, который вам неудобен",
        description="Студенты Школы 21 делают проекты, и реальные городские проблемы могут стать для них темой работы. Расскажите, чем неудобно пользоваться городским сервисом, и предложите, как это улучшить.",
        category="monitoring",
        location_type="online",
        duration_minutes=10,
        max_participants=60,
        steps_instructions="Вспомните ситуацию, когда городской сервис (транспорт, запись к врачу, оплата ЖКУ, парковки) оказался неудобным. Опишите её и предложите, что хотелось бы изменить.",
        participant_note="Не указывайте личные данные: номера карт, полисов, адрес проживания. Достаточно описать ситуацию.",
        points=20,
        verification_mode="manual",
        status="approved",
        moderation_comment="Согласовано: критерии понятные, личных данных не запрашивается.",
    )

    # ================= Велобюро «Круг» =================

    route = make_task(
        cycling,
        18,
        [
            "Указан участок или ориентир, где проблема",
            "Описано, что именно мешает проезду: обрыв дорожки, припаркованные машины, ремонт, снег или бордюр",
            "Если есть безопасный объезд, он назван в отчёте",
        ],
        title="Найдите места, где велодорожка внезапно обрывается",
        description="Велосипедисты чаще всего жалуются не на отсутствие дорожек, а на то, что они обрываются без предупреждения, перекрыты машинами или заканчиваются бордюром. Отметьте такие места на набережных, мы соберём их в список для городских служб.",
        category="monitoring",
        location_type="multi",
        location_zone="Кремлёвская набережная и экстрим-парк «Урам»",
        coordinates_json=_route_points(),
        duration_minutes=25,
        max_participants=25,
        steps_instructions="1. Выберите один участок набережной и пройдите или проедьте его.\n2. Найдите место, где дорожка прерывается или ехать небезопасно.\n3. В отчёте назовите ориентир, опишите, что мешает, и напишите, как это можно объехать.",
        participant_note="Вести велосипед по пешеходной зоне нужно шагом. Если на участке нет велодорожки, так и напишите, это тоже полезная информация.",
        points=45,
        verification_mode="manual",
        status="approved",
        moderation_comment="Согласовано: понятные критерии, баллы соответствуют трудоёмкости.",
    )
    cycling_poll = make_task(
        cycling,
        12,
        [
            "Даны ответы на все 3 вопроса опроса",
            "Простой переход на страницу без ответов не засчитывается",
        ],
        title="Опрос: как вы ездите по Казани на велосипеде и самокате",
        description="Велобюро «Круг» готовит предложения по развитию велосети. Три коротких вопроса помогут понять, где велодорожки нужны в первую очередь.",
        category="poll",
        location_type="online",
        duration_minutes=3,
        steps_instructions="Ответьте на 3 вопроса мини-опроса и отправьте ответы. Баллы начисляются автоматически.",
        points=5,
        verification_mode="poll",
        poll_questions_json=json.dumps(
            [
                {
                    "id": "q1",
                    "question": "Как часто вы ездите по городу на велосипеде или самокате?",
                    "options": [
                        "Почти каждый день",
                        "Несколько раз в неделю",
                        "Только в тёплый сезон по выходным",
                        "Не езжу, но хотел(а) бы",
                    ],
                },
                {
                    "id": "q2",
                    "question": "Что мешает ездить чаще?",
                    "options": [
                        "Нет безопасных велодорожек",
                        "Нет парковок у места назначения",
                        "Плохая уборка зимой",
                        "Опасные перекрёстки",
                    ],
                },
                {
                    "id": "q3",
                    "question": "Где в первую очередь нужна новая велодорожка?",
                    "options": [
                        "В центре и на набережных",
                        "В спальных районах",
                        "По дороге на работу или учёбу",
                        "Между парками и скверами",
                    ],
                },
            ],
            ensure_ascii=False,
        ),
        status="approved",
        moderation_comment="Согласовано: автоматическое подтверждение мини-опроса.",
    )
    winter_ride = make_task(
        cycling,
        11,
        [
            "Очное участие в зимнем заезде",
            "Введён личный код, который выдаёт организатор на финише",
            "Повторно использованный код отклоняется автоматически",
        ],
        title="Зимний заезд: проверим, чистят ли велодорожки",
        description="Спокойная поездка в тёплой компании от парка имени Горького вдоль набережной. По дороге отмечаем участки, где наледь или снег мешают проезду, чтобы передать список в службы уборки.",
        category="event",
        location_type="address",
        address_raw="Парк имени Горького (ул. Николая Ершова, 5)",
        address_normalized=_PARK_GORKY_ADDRESS,
        address_verified_source="demo_directory",
        coordinates_json=json.dumps([_PARK_GORKY_COORDS], ensure_ascii=False),
        schedule_mode="fixed",
        event_start_at=at(11, "11:00"),
        event_end_at=at(11, "12:30"),
        duration_minutes=90,
        max_participants=20,
        steps_instructions="1. Приезжайте к главному входу в парк к 10:45 со своим велосипедом.\n2. Проедьте маршрут вместе с группой, отмечая проблемные участки.\n3. На финише получите код у организатора и введите его в карточке задания.",
        training_material="Для езды по снегу снизьте давление в шинах и держите дистанцию не меньше трёх метров. Шлем обязателен.",
        points=35,
        verification_mode="code",
        offline_codes_json=codes_json("KRUG-WINTER", 5),
        participant_note="Нужен исправный велосипед и тёплая одежда. Если на дорогах гололёд, заезд могут перенести, об этом сообщим в карточке задания.",
        status="approved",
        moderation_comment="Согласовано: понятный маршрут и код для подтверждения участия.",
    )
    racks = make_task(
        cycling,
        21,
        ["Указано место велопарковки", "В отчёте есть количество исправных стоек"],
        title="Посчитайте исправные велостойки во дворах",
        description="Соберём примеры велопарковок, где стойки шатаются или к ним трудно подойти.",
        category="monitoring",
        location_type="multi",
        location_zone="Жилые дворы Казани",
        duration_minutes=15,
        steps_instructions="Осмотрите одну велопарковку во дворе и посчитайте стойки, к которым можно пристегнуть велосипед.",
        points=35,
        verification_mode="manual",
        status="rejected",
        moderation_comment="Укажите дворы, которые можно проверить, и уточните, как считать стойки на одной парковке.",
    )
    finished = make_task(
        cycling,
        -3,
        ["В отчёте указаны вход в парк и число стоек рядом с ним"],
        title="Осмотрите велопарковки у входов в парк Горького",
        description="Проверили, возле каких входов в парк можно оставить велосипед.",
        category="monitoring",
        location_type="multi",
        location_zone="Входы в парк имени Горького",
        duration_minutes=15,
        steps_instructions="Выберите один вход в парк и запишите, есть ли рядом велопарковка.",
        points=25,
        verification_mode="manual",
        status="completed",
    )

    # Заявка с предупреждением #1: завышенные баллы + расплывчатый критерий (средний риск)
    overpriced_online = make_task(
        cycling,
        15,
        ["Написать хороший отзыв о веломаршрутах"],
        title="Быстрая оценка карты веломаршрутов на сайте",
        description="Откройте страницу веломаршрутов Казани и напишите общее впечатление о том, удобно ли ей пользоваться.",
        category="monitoring",
        location_type="online",
        duration_minutes=10,
        max_participants=50,
        steps_instructions="Откройте карту веломаршрутов, посмотрите пару улиц и напишите отзыв.",
        points=2500,
        verification_mode="manual",
        status="pending_moderation",
        ai_precheck_json=json.dumps(
            {
                "verdict": "needs_fix",
                "confidence": 0.89,
                "risk_level": "medium",
                "summary": "Завышенная награда (2500 б. за 10 мин онлайн) и неизмеримый критерий проверки — требуется правка.",
                "issues": [
                    "Награда 2500 б. несоразмерна 10-минутному онлайн-заданию.",
                    "Критерий «Написать хороший отзыв» субъективен и не позволяет однозначно проверять отчёты.",
                ],
                "suggested_comment": "Снизьте награду до 15–30 баллов и уточните измеримые критерии проверки (например, указать конкретный участок и замечание).",
                "source": "agent_precheck",
                "trace": [
                    {"step": 1, "tool": "check_required_fields", "status": "ok", "detail": "Поля, 1 критерий, формат места (online) и 2500 б. заполнены."},
                    {"step": 2, "tool": "check_duplicate_tasks", "status": "ok", "detail": "Дубликатов среди существующих заданий не обнаружено."},
                    {
                        "step": 3,
                        "tool": "policy_and_clarity_audit",
                        "status": "warn",
                        "detail": "Выявлены замечания по 2 из 3 осей аудита (уверенность 89%).",
                        "checks": [
                            {"label": "Критерии проверки", "status": "warn", "detail": "Формулировка «хороший отзыв» неизмерима — уточните, какие факты должен указать участник."},
                            {"label": "Соразмерность баллов", "status": "warn", "detail": "Награда 2500 б. выглядит завышенной для формата «online» (10 мин) — стоит проверить бюджет."},
                            {"label": "Согласованность и регламент", "status": "pass", "detail": "Скрытой рекламы и запроса персональных данных не выявлено."},
                        ],
                    },
                ],
            },
            ensure_ascii=False,
        ),
    )

    # Заявка с предупреждением #2: пересечение с существующим опросом + коммерческая реклама (высокий риск)
    duplicate_promo = make_task(
        school,
        14,
        [
            "Пройден опрос про зимние парки и скверы",
            "Приложена подписка на коммерческий канал партнёра и скриншот чека оплаты",
        ],
        title="Опрос: что нужно паркам и скверам зимой (бонус от партнёра)",
        description="Сбираем мнения горожан о парках и скверах зимой. Дополнительно подпишитесь на канал магазина электроники со скидкой 50% на первый заказ и приложите чек покупки.",
        category="poll",
        location_type="online",
        duration_minutes=5,
        steps_instructions="Пройдите опрос, подпишитесь на рекламный канал партнёра и приложите скриншот заказа.",
        points=50,
        verification_mode="manual",
        status="pending_moderation",
        ai_precheck_json=json.dumps(
            {
                "verdict": "needs_fix",
                "confidence": 0.94,
                "risk_level": "high",
                "summary": "Обнаружено пересечение с активным опросом и коммерческая реклама стороннего магазина — рекомендуется вернуть.",
                "issues": [
                    "Обнаружено очень похожее задание: «Опрос: что нужно паркам и скверам зимой» (сходство 72%).",
                    "В описании и критериях присутствуют реклама стороннего магазина и требование покупки.",
                ],
                "suggested_comment": "Уберите коммерческую рекламу и требование покупки; тема дублирует уже опубликованный зимний опрос Дирекции парков.",
                "source": "agent_precheck",
                "trace": [
                    {"step": 1, "tool": "check_required_fields", "status": "ok", "detail": "Поля, 2 критерия, формат места (online) и 50 б. заполнены."},
                    {"step": 2, "tool": "check_duplicate_tasks", "status": "warn", "detail": "Найдено пересечение (72%) с активным заданием «Опрос: что нужно паркам и скверам зимой»."},
                    {
                        "step": 3,
                        "tool": "policy_and_clarity_audit",
                        "status": "fail",
                        "detail": "Нарушение регламента портала «Моя Казань» (уверенность 94%).",
                        "checks": [
                            {"label": "Критерии проверки", "status": "warn", "detail": "Требование подписки и чека оплаты стороннего магазина не относится к городской инициативе."},
                            {"label": "Соразмерность баллов", "status": "pass", "detail": "Награда 50 б. в допустимом диапазоне."},
                            {"label": "Согласованность и регламент", "status": "fail", "detail": "Выявлена коммерческая реклама и дублирование активного городского опроса."},
                        ],
                    },
                ],
            },
            ensure_ascii=False,
        ),
    )

    tasks = [
        usability,
        tour,
        school_poll,
        idea,
        route,
        cycling_poll,
        winter_ride,
        racks,
        finished,
        overpriced_online,
        duplicate_promo,
    ]
    db.add_all(tasks)

    demo_submissions = [
        (
            idea,
            "Неудобно ехать на автобусе: время прибытия в приложении часто не совпадает с реальным, "
            "иногда автобус приходит на 5–7 минут раньше. Хотелось бы сервис, где пассажиры отмечают "
            "реальное отставание от расписания.",
            "Назван городской транспортный сервис, описана проблема с расписанием и предложено решение.",
            0.93,
            [
                {"step": 1, "tool": "check_idempotency", "status": "ok", "detail": "Повторных начислений по данному заданию нет."},
                {"step": 2, "tool": "check_report_completeness", "status": "ok", "detail": "Отчёт содержит 215 симв.."},
                {"step": 3, "tool": "check_antifraud_duplicates", "status": "ok", "detail": "Дублей фотографий (SHA-256) и повторов текста не выявлено."},
                {"step": 4, "tool": "decompose_task_criteria", "status": "ok", "detail": "Выделено 3 содержательных критерия задания."},
                {
                    "step": 5,
                    "tool": "verify_criteria_eval",
                    "status": "ok",
                    "detail": "Проверено критериев: 3/3. Все пункты подтверждены текстом отчёта (уверенность 93%).",
                    "checks": [
                        {"label": "Назван городской сервис или процесс, которым неудобно пользоваться", "status": "pass", "detail": "Указано приложение расписания автобусов."},
                        {"label": "Описано, что именно вызывает трудности", "status": "pass", "detail": "Фактическое прибытие расходится с приложением на 5–7 минут."},
                        {"label": "Предложено, как это могло бы работать удобнее", "status": "pass", "detail": "Предложены пользовательские отметки реального отставания."},
                    ],
                },
                {"step": 6, "tool": "routing_decision", "status": "ok", "detail": "Итоговый маршрут: pending_organizer (критерии: 3/3) — передано организатору."},
            ],
        ),
        (
            route,
            "На Кремлёвской набережной у спуска к воде велодорожка заканчивается без предупреждения: "
            "дальше только пешеходная плитка и нет знака «Спешьтесь». Безопасно объехать можно только "
            "по проезжей части.",
            "Указан ориентир на набережной, характер обрыва велодорожки и вариант объезда.",
            0.92,
            [
                {"step": 1, "tool": "check_idempotency", "status": "ok", "detail": "Повторных начислений по данному заданию нет."},
                {"step": 2, "tool": "check_report_completeness", "status": "ok", "detail": "Отчёт содержит 197 симв.."},
                {"step": 3, "tool": "check_antifraud_duplicates", "status": "ok", "detail": "Дублей фотографий (SHA-256) и повторов текста не выявлено."},
                {"step": 4, "tool": "decompose_task_criteria", "status": "ok", "detail": "Выделено 3 содержательных критерия задания."},
                {
                    "step": 5,
                    "tool": "verify_criteria_eval",
                    "status": "ok",
                    "detail": "Проверено критериев: 3/3. Все пункты подтверждены текстом отчёта (уверенность 92%).",
                    "checks": [
                        {"label": "Указан участок или ориентир, где проблема", "status": "pass", "detail": "Кремлёвская набережная у спуска к воде."},
                        {"label": "Описано, что именно мешает проезду: обрыв дорожки, припаркованные машины, ремонт, снег или бордюр", "status": "pass", "detail": "Велодорожка внезапно обрывается на пешеходной плитке без знака."},
                        {"label": "Если есть безопасный объезд, он назван в отчёте", "status": "pass", "detail": "Указано, что объезд возможен только по проезжей части."},
                    ],
                },
                {"step": 6, "tool": "routing_decision", "status": "ok", "detail": "Итоговый маршрут: pending_organizer (критерии: 3/3) — передано организатору."},
            ],
        ),
    ]
    for task, report, summary, conf, trace in demo_submissions:
        db.add(TaskParticipation(task=task, resident=resident))
        db.add(
            Submission(
                task=task,
                resident=resident,
                report_text=report,
                status="pending_organizer",
                ai_verdict="approve",
                ai_confidence=conf,
                ai_summary=summary,
                ai_trace_json=json.dumps(trace, ensure_ascii=False),
                auto_processed=False,
                duplicate_flag=False,
            )
        )

    db.add(PlatformSetting(key=_SEED_KEY, value="true"))

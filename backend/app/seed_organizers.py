import json
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.addresses import KAZAN_DEMO_ADDRESSES
from app.models import PlatformSetting, Submission, Task, TaskParticipation, User


_SEED_KEY = "organizer_demo_scenarios_v1"
_KAZAN_TZ = timezone(timedelta(hours=3))
_SCHOOL_ADDRESS = "Казань, Спартаковская улица, 2 к2"


def _demo_user(db: Session, name: str, role: str, department: str) -> User:
    user = db.query(User).filter_by(name=name, role=role).first()
    if user is None:
        user = User(name=name, role=role, department=department, points_balance=0)
        db.add(user)
    return user


def _task(organizer: User, deadline_offset: int, criteria: list[str], **fields) -> Task:
    deadline = (datetime.now(_KAZAN_TZ).date() + timedelta(days=deadline_offset)).isoformat()
    return Task(
        organizer=organizer,
        deadline=deadline,
        report_deadline_at=f"{deadline}T20:00+03:00",
        conditions="; ".join(criteria),
        criteria_json=json.dumps(criteria, ensure_ascii=False),
        **fields,
    )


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
    if db.get(PlatformSetting, _SEED_KEY):
        return

    school = _demo_user(db, "Школа 21", "organizer", "Казанский кампус · демо")
    cycling = _demo_user(db, "Велобюро «Круг»", "organizer", "Городские веломаршруты · демо")
    resident = _demo_user(db, "Мария Кузнецова", "resident", "Участник демосценария")
    workshop_day = (datetime.now(_KAZAN_TZ).date() + timedelta(days=8)).isoformat()

    website = _task(
        school,
        14,
        ["Назван раздел портала", "Указано, удалось ли найти нужную информацию", "Приведён конкретный пример"],
        title="Проверьте, легко ли найти расписание на портале «Моя Казань»",
        description="Проверим, насколько понятно устроен раздел «Мероприятия» для человека, который открыл его впервые.",
        category="monitoring",
        location_type="online",
        duration_minutes=10,
        max_participants=40,
        steps_instructions="Откройте my.kzn.ru и зайдите в раздел «Мероприятия». Найдите время и место любого события. Напишите, что нашлось сразу и где пришлось поискать.",
        participant_note="В отчёте достаточно описать свой путь по сайту. Вход в личный кабинет не нужен.",
        points=30,
        status="approved",
    )
    workshop = _task(
        school,
        8,
        ["Выполнено упражнение на демостранице", "Введён код, выданный после встречи"],
        title="Проверьте веб-страницу с клавиатуры на занятии в «Школе 21»",
        description="На пробном занятии покажем, как найти места, до которых нельзя добраться клавишей Tab.",
        category="event",
        location_type="address",
        address_raw=_SCHOOL_ADDRESS,
        address_normalized=_SCHOOL_ADDRESS,
        address_verified_source="external",
        coordinates_json=json.dumps([{"label": _SCHOOL_ADDRESS, "lat": 55.781963, "lng": 49.124879}], ensure_ascii=False),
        schedule_mode="fixed",
        event_start_at=f"{workshop_day}T18:00+03:00",
        event_end_at=f"{workshop_day}T18:45+03:00",
        duration_minutes=45,
        max_participants=18,
        steps_instructions="На занятии откройте учебную страницу и пройдите по ссылкам и кнопкам с помощью Tab. Получите у ведущего тестовый код и введите его в форме отчёта.",
        points=55,
        verification_mode="code",
        offline_codes_json=json.dumps([{"code": code, "used_by": None} for code in ("S21-KZN-101", "S21-KZN-102")]),
        status="pending_moderation",
    )
    route = _task(
        cycling,
        18,
        ["Указан осмотренный участок", "Назван хотя бы один понятный указатель или место, где его не хватает"],
        title="Проверьте указатели на веломаршруте вдоль Казанки",
        description="Соберём места, где на прогулке трудно понять, в какую сторону ехать дальше.",
        category="monitoring",
        location_type="multi",
        location_zone="Кремлёвская набережная и экстрим-парк «Урам»",
        coordinates_json=_route_points(),
        duration_minutes=25,
        max_participants=25,
        steps_instructions="Выберите один участок и пройдите его пешком. Посмотрите на развилки и входы. В отчёте назовите конкретное место и напишите, какой указатель там помог бы.",
        points=45,
        status="approved",
    )
    racks = _task(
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
        status="rejected",
        moderation_comment="Укажите дворы, которые можно проверить, и уточните, как считать стойки на одной парковке.",
    )
    finished = _task(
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
        status="completed",
    )

    db.add_all([website, workshop, route, racks, finished])
    for task, report in [
        (website, "На главной странице нашла «Мероприятия» в меню. В карточке сразу видно дату, но за адресом пришлось открыть описание."),
        (route, "Проверила вход на Кремлёвскую набережную со стороны улицы Федосеевской. На развилке у спуска не хватает стрелки к велодорожке."),
    ]:
        db.add(TaskParticipation(task=task, resident=resident))
        db.add(Submission(task=task, resident=resident, report_text=report, status="pending_organizer"))
    db.add(PlatformSetting(key=_SEED_KEY, value="true"))

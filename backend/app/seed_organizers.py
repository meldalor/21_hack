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
        ai_precheck_json=json.dumps(
            {
                "verdict": "approve",
                "confidence": 0.93,
                "risk_level": "low",
                "summary": "Заявка «Школы 21» соответствует регламенту: адрес подтверждён, заданы 2 одноразовых кода.",
                "issues": [],
                "suggested_comment": "Можно согласовать к публикации.",
                "source": "agent_precheck",
                "trace": [
                    {"step": 1, "tool": "check_required_fields", "status": "ok", "detail": "Поля, 2 критерия, адрес и 2 одноразовых кода (S21-KZN-101..102) заданы корректно."},
                    {"step": 2, "tool": "check_duplicate_tasks", "status": "ok", "detail": "Дубликатов среди существующих заданий не обнаружено."},
                    {
                        "step": 3,
                        "tool": "policy_and_clarity_audit",
                        "status": "ok",
                        "detail": "Аудит по 3 осям пройден (уверенность 93%).",
                        "checks": [
                            {"label": "Критерии проверки", "status": "pass", "detail": "Выполнение упражнения и ввод кода ведущего однозначно проверяемы."},
                            {"label": "Соразмерность баллов", "status": "pass", "detail": "Награда 55 б. соразмерна очному 45-минутному занятию."},
                            {"label": "Согласованность и регламент", "status": "pass", "detail": "Формат, расписание и адрес согласованы, рекламы и ПДн нет."},
                        ],
                    },
                ],
            },
            ensure_ascii=False,
        ),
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
    demo_submissions = [
        (
            website,
            "На главной странице нашла «Мероприятия» в меню. В карточке сразу видно дату, но за адресом пришлось открыть описание.",
            "Отчёт подробный и закрывает все 3 критерия задания.",
            0.93,
            [
                {"step": 1, "tool": "check_idempotency", "status": "ok", "detail": "Повторных начислений по данному заданию нет."},
                {"step": 2, "tool": "check_report_completeness", "status": "ok", "detail": "Отчёт содержит 118 симв.."},
                {"step": 3, "tool": "check_antifraud_duplicates", "status": "ok", "detail": "Дублей фотографий (SHA-256) и повторов текста не выявлено."},
                {"step": 4, "tool": "decompose_task_criteria", "status": "ok", "detail": "Задание декомпозировано на 3 проверяемых критерия."},
                {
                    "step": 5,
                    "tool": "verify_criteria_eval",
                    "status": "ok",
                    "detail": "Проверено критериев: 3/3. Все пункты подтверждены текстом отчёта (уверенность 93%).",
                    "checks": [
                        {"label": "Назван раздел портала", "status": "pass", "detail": "Указан раздел «Мероприятия» в главном меню."},
                        {"label": "Указано, удалось ли найти нужную информацию", "status": "pass", "detail": "Описан результат поиска даты и адреса события."},
                        {"label": "Приведён конкретный пример", "status": "pass", "detail": "Отмечено, что дата видна в карточке, а адрес — внутри описания."},
                    ],
                },
                {"step": 6, "tool": "routing_decision", "status": "ok", "detail": "Итоговый маршрут: pending_organizer (критерии: 3/3) — передано организатору."},
            ],
        ),
        (
            route,
            "Проверила вход на Кремлёвскую набережную со стороны улицы Федосеевской. На развилке у спуска не хватает стрелки к велодорожке.",
            "Указан конкретный участок маршрута и место, где нужен указатель.",
            0.91,
            [
                {"step": 1, "tool": "check_idempotency", "status": "ok", "detail": "Повторных начислений по данному заданию нет."},
                {"step": 2, "tool": "check_report_completeness", "status": "ok", "detail": "Отчёт содержит 126 симв.."},
                {"step": 3, "tool": "check_antifraud_duplicates", "status": "ok", "detail": "Дублей фотографий (SHA-256) и повторов текста не выявлено."},
                {"step": 4, "tool": "decompose_task_criteria", "status": "ok", "detail": "Задание декомпозировано на 2 проверяемых критерия."},
                {
                    "step": 5,
                    "tool": "verify_criteria_eval",
                    "status": "ok",
                    "detail": "Проверено критериев: 2/2. Участок и предложение по навигации указаны (уверенность 91%).",
                    "checks": [
                        {"label": "Указан осмотренный участок", "status": "pass", "detail": "Назван вход на Кремлёвскую набережную с ул. Федосеевской."},
                        {"label": "Назван хотя бы один понятный указатель или место, где его не хватает", "status": "pass", "detail": "Отмечена нехватка стрелки к велодорожке на развилке у спуска."},
                    ],
                },
                {"step": 6, "tool": "routing_decision", "status": "ok", "detail": "Итоговый маршрут: pending_organizer (критерии: 2/2) — передано организатору."},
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

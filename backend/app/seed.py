import json
from sqlalchemy.orm import Session

from app.addresses import KAZAN_DEMO_ADDRESSES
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
from app.seed_organizers import (
    at,
    build_precheck,
    codes_json,
    make_task,
    seed_organizer_examples,
)


PARK_GORKY = {"lat": 55.7976, "lng": 49.1511, "label": "Парк имени Горького (ул. Николая Ершова, 5)"}
FAMILY_CENTER = {"lat": 55.8128, "lng": 49.1086, "label": "Центр семьи «Казан» (ул. Сибгата Хакима, 4)"}


_SHOPPER_DESCRIPTION = "Многоразовая сумка с городской символикой."

_OLD_RIVERFRONT_POINTS = {
    "г. Казань, ул. Федосеевская, д. 1 (Кремлёвская набережная)": (55.8015, 49.1088),
    "г. Казань, Кремлёвская набережная, д. 33 (Парк «Урам»)": (55.8037, 49.1407),
}


def _update_saved_riverfront_points(db: Session) -> None:
    corrections = {
        label: (_OLD_RIVERFRONT_POINTS[place["normalized_address"]], place["lat"], place["lng"])
        for place in KAZAN_DEMO_ADDRESSES
        if place["normalized_address"] in _OLD_RIVERFRONT_POINTS
        for label in (place["normalized_address"], place["label"])
    }

    tasks = db.query(Task).filter(
        Task.coordinates_json.contains("49.1088") | Task.coordinates_json.contains("49.1407")
    )
    for task in tasks:
        try:
            points = json.loads(task.coordinates_json)
        except (TypeError, ValueError):
            continue
        if not isinstance(points, list):
            continue
        changed = False
        for point in points:
            if not isinstance(point, dict) or not isinstance(point.get("label"), str):
                continue
            correction = corrections.get(point["label"])
            if correction and (point.get("lat"), point.get("lng")) == correction[0]:
                _, point["lat"], point["lng"] = correction
                changed = True
        if changed:
            task.coordinates_json = json.dumps(points, ensure_ascii=False)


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
        _update_saved_riverfront_points(db)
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

    # 1. Кормушки для птиц в парке Горького (очное, подтверждение кодом)
    feeders = make_task(
        organizer,
        9,
        [
            "Очное участие в акции на площадке парка",
            "Введён личный код, который выдаёт координатор после акции",
            "Повторно использованный код отклоняется автоматически",
        ],
        id=1,
        title="Развесим кормушки для птиц в парке имени Горького",
        description="Вместе с сотрудниками дирекции развесим кормушки вдоль центральной аллеи и расскажем, чем можно и нельзя подкармливать зимующих птиц.",
        category="subbotnik",
        location_type="address",
        address_raw="Парк имени Горького (ул. Николая Ершова, 5)",
        address_normalized="г. Казань, ул. Николая Ершова, д. 5 (ЦПКиО им. Горького)",
        address_verified_source="demo_directory",
        location_zone=None,
        coordinates_json=json.dumps([PARK_GORKY], ensure_ascii=False),
        schedule_mode="fixed",
        event_start_at=at(9, "11:00"),
        event_end_at=at(9, "12:30"),
        duration_minutes=90,
        max_participants=40,
        steps_instructions="1. Подойдите к главному входу в парк к 11:00, вас встретит координатор.\n2. Получите кормушки и корм, вместе с группой развесьте их на закреплённом участке аллеи.\n3. В конце акции получите личный код и введите его в карточке задания.",
        training_material="Птицам подходят семена подсолнечника, пшено и несолёное сало. Хлеб, соль и жареные семечки им вредны.",
        points=25,
        is_one_time=True,
        requires_photo=False,
        verification_mode="code",
        offline_codes_json=codes_json("PARK-BIRD", 5),
        participant_note="Кормушки и корм выдаём на месте. Одевайтесь по погоде и берите тёплые перчатки.",
        status="approved",
        moderation_comment="Согласовано: понятное место и время, подтверждение по одноразовым кодам.",
        ai_precheck_json=build_precheck(
            "Адрес подтверждён, заданы 5 одноразовых кодов, дублей не найдено.",
            (
                "Все обязательные поля заполнены, 25 баллов в допустимом диапазоне.",
                "Дубликатов среди активных заданий не обнаружено.",
                "Критерии измеримы, рекламы и персональных данных нет.",
            ),
            confidence=0.94,
        ),
    )

    # 2. Опрос про зимние прогулки в парках (автоподтверждение)
    poll_questions = [
        {
            "id": "q1",
            "question": "В каком парке или сквере вы чаще всего гуляете зимой?",
            "options": [
                "Парк имени Горького",
                "Кремлёвская набережная",
                "Парк «Урам»",
                "Сквер рядом с домом",
            ],
        },
        {
            "id": "q2",
            "question": "Чего вам больше всего не хватает на зимних прогулках?",
            "options": [
                "Расчищенных дорожек",
                "Освещения в вечернее время",
                "Мест, где можно согреться",
                "Катка и проката инвентаря",
            ],
        },
        {
            "id": "q3",
            "question": "Как часто вы выходите в парк в холодное время года?",
            "options": [
                "Почти каждый день",
                "Несколько раз в неделю",
                "Раз в неделю или реже",
                "Практически не выхожу",
            ],
        },
    ]
    poll_criteria = [
        "Заполнены ответы на все 3 обязательных вопроса мини-опроса",
        "Простой переход на страницу без отправки ответов не засчитывается",
    ]
    poll = make_task(
        organizer,
        14,
        poll_criteria,
        id=2,
        title="Опрос: что нужно паркам и скверам зимой",
        description="Дирекция парков и скверов собирает мнения горожан, чтобы спланировать зимнее содержание территорий и новые зоны отдыха.",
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
        duration_minutes=3,
        max_participants=None,
        steps_instructions="1. Откройте форму мини-опроса.\n2. Выберите вариант ответа в каждом из 3 вопросов.\n3. Нажмите «Отправить на проверку»: баллы начислятся автоматически.",
        training_material=None,
        points=5,
        is_one_time=True,
        requires_photo=False,
        verification_mode="poll",
        poll_questions_json=json.dumps(poll_questions, ensure_ascii=False),
        participant_note=None,
        status="approved",
        moderation_comment="Согласовано: автоматическое подтверждение мини-опроса.",
        ai_precheck_json=build_precheck(
            "Онлайн мини-опрос из 3 вопросов, автоподтверждение без нагрузки на модератора.",
            (
                "Заданы 3 вопроса опроса, 5 баллов.",
                "Дублей не найдено.",
                "Цифровое подтверждение работает автоматически.",
            ),
            confidence=0.98,
            comment="Рекомендовано к публикации.",
        ),
    )

    # 3. Зимний семейный фестиваль (на модерации)
    festival = make_task(
        organizer,
        13,
        [
            "Очное участие в смене на площадке фестиваля",
            "Введён личный код, который выдаёт координатор после смены",
            "Повторно использованный код отклоняется автоматически",
        ],
        id=3,
        title="Помогите принять гостей зимнего семейного фестиваля",
        description="У Центра семьи «Казан» пройдёт открытый зимний фестиваль с мастер-классами и горячим чаем. Волонтёры направляют гостей по площадкам и помогают на чайной точке.",
        category="volunteering",
        location_type="address",
        address_raw="Центр семьи «Казан» (ул. Сибгата Хакима, 4)",
        address_normalized="г. Казань, ул. Сибгата Хакима, д. 4 (Центр семьи «Казан»)",
        address_verified_source="demo_directory",
        location_zone=None,
        coordinates_json=json.dumps([FAMILY_CENTER], ensure_ascii=False),
        schedule_mode="fixed",
        event_start_at=at(13, "11:00"),
        event_end_at=at(13, "14:00"),
        duration_minutes=180,
        max_participants=20,
        steps_instructions="1. Подойдите к штабу волонтёров у главного входа в 10:45.\n2. Пройдите короткий инструктаж и отработайте смену на закреплённой точке.\n3. Получите личный код у координатора и введите его в карточке задания.",
        training_material="Инструктаж проводится на месте за 15 минут до начала. Опыт работы волонтёром не нужен.",
        points=30,
        is_one_time=True,
        requires_photo=False,
        verification_mode="code",
        offline_codes_json=codes_json("PARK-FEST", 3),
        participant_note="Для волонтёров организованы горячий чай и тёплая комната отдыха.",
        status="pending_moderation",
        moderation_comment=None,
        ai_precheck_json=build_precheck(
            "Новая заявка прошла автопроверку: адрес подтверждён, заданы 3 одноразовых кода, дублей нет.",
            (
                "Все обязательные поля и 3 одноразовых кода (PARK-FEST-101..103) заданы.",
                "Совпадений с существующими заданиями не обнаружено.",
                "Критерии подтверждения однозначны, нагрузка на модератора низкая.",
            ),
            confidence=0.92,
            comment="Рекомендуется согласовать: подтверждение по одноразовым кодам исключает ручную проверку отчётов.",
            source="agent_precheck",
            checks=[
                {"label": "Критерии проверки", "status": "pass", "detail": "Очное участие и одноразовый код однозначно проверяются системой."},
                {"label": "Соразмерность баллов", "status": "pass", "detail": "Награда 30 б. соразмерна 3-часовой волонтёрской смене."},
                {"label": "Согласованность и регламент", "status": "pass", "detail": "Противоречий, рекламы и запроса ПДн не выявлено."},
            ],
        ),
    )

    # 4. Состояние дорожек после снегопада (ИИ-проверка отчёта)
    snow = make_task(
        organizer,
        20,
        [
            "Указано конкретное место или ориентир в Казани",
            "Описано состояние дорожек: расчищены полностью, частично или нет, есть ли наледь (от 25 символов)",
            "Формальные отписки и дубли возвращаются автоматически",
        ],
        id=4,
        title="Расскажите, расчищены ли дорожки в вашем сквере после снегопада",
        description="Дирекция собирает данные о том, где дорожки и входы в скверы расчищены плохо, и передаёт их подрядчикам по уборке.",
        category="monitoring",
        location_type="multi",
        address_raw=None,
        address_normalized=None,
        address_verified_source=None,
        location_zone="Любой сквер, парк или пешеходная дорожка в пределах Казани",
        coordinates_json="[]",
        schedule_mode="flexible",
        event_start_at=None,
        event_end_at=None,
        duration_minutes=15,
        max_participants=None,
        steps_instructions="1. В течение двух суток после снегопада пройдите по знакомому скверу или дорожке.\n2. Отметьте, расчищены ли проходы, есть ли наледь, свободны ли пандусы и спуски.\n3. Отправьте текстовый отчёт: место, что вы увидели и что именно мешает.",
        training_material=None,
        points=15,
        is_one_time=True,
        requires_photo=False,
        verification_mode="manual",
        participant_note="Не подходите к технике, которая чистит снег. Достаточно описать место в отчёте.",
        status="approved",
        moderation_comment="Согласовано. Отчёты проверяет организатор с подсказкой ИИ.",
        ai_precheck_json=build_precheck(
            "Чёткие критерии для ИИ-верификации отчёта.",
            (
                "Поля заполнены, 15 баллов.",
                "Дублей не найдено.",
                "Критерии измеримы и подходят под ИИ-предпроверку.",
            ),
            confidence=0.95,
            comment="Одобрено для публикации.",
        ),
    )

    db.add_all([feeders, poll, festival, snow])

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

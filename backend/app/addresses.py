import os
import re
from typing import Any

# Локальный демосправочник адресов и общественных пространств Казани с координатами (WGS84)
KAZAN_DEMO_ADDRESSES: list[dict[str, Any]] = [
    {"label": "Парк имени Горького (ул. Николая Ершова, 5)", "normalized_address": "г. Казань, ул. Николая Ершова, д. 5 (ЦПКиО им. Горького)", "district": "Вахитовский", "lat": 55.7976, "lng": 49.1511},
    {"label": "Кремлёвская набережная (ул. Федосеевская, 1)", "normalized_address": "г. Казань, ул. Федосеевская, д. 1 (Кремлёвская набережная)", "district": "Вахитовский", "lat": 55.8015, "lng": 49.1088},
    {"label": "Центр семьи «Казан» (ул. Сибгата Хакима, 4)", "normalized_address": "г. Казань, ул. Сибгата Хакима, д. 4 (Центр семьи «Казан»)", "district": "Ново-Савиновский", "lat": 55.8128, "lng": 49.1086},
    {"label": "Экстрим-парк «Урам» (Кремлёвская набережная, 33)", "normalized_address": "г. Казань, Кремлёвская набережная, д. 33 (Парк «Урам»)", "district": "Вахитовский", "lat": 55.8037, "lng": 49.1407},
    {"label": "Набережная озера Кабан (ул. Марджани, 18)", "normalized_address": "г. Казань, ул. Шигабутдина Марджани, д. 18 (Набережная оз. Кабан)", "district": "Вахитовский", "lat": 55.7784, "lng": 49.1194},
    {"label": "Парк Победы (пр. Ямашева, 43)", "normalized_address": "г. Казань, пр. Хусаина Ямашева, д. 43 (Парк Победы)", "district": "Ново-Савиновский", "lat": 55.8286, "lng": 49.1083},
    {"label": "Парк «Чёрное озеро» (ул. Дзержинского, 13)", "normalized_address": "г. Казань, ул. Дзержинского, д. 13 (Парк «Чёрное озеро»)", "district": "Вахитовский", "lat": 55.7950, "lng": 49.1167},
    {"label": "Горкинско-Ометьевский лес (пр. Победы, 69)", "normalized_address": "г. Казань, пр. Победы, д. 69 (Горкинско-Ометьевский лес)", "district": "Советский", "lat": 55.7568, "lng": 49.2055},
    {"label": "Сквер им. Карима Тинчурина (ул. Татарстан, 1)", "normalized_address": "г. Казань, ул. Татарстан, д. 1 (Сквер им. К. Тинчурина)", "district": "Вахитовский", "lat": 55.7793, "lng": 49.1112},
    {"label": "ул. Баумана, 51 (пешеходная зона)", "normalized_address": "г. Казань, ул. Баумана, д. 51", "district": "Вахитовский", "lat": 55.7905, "lng": 49.1149},
    {"label": "ул. Кремлёвская, 1 (Мэрия Казани)", "normalized_address": "г. Казань, ул. Кремлёвская, д. 1", "district": "Вахитовский", "lat": 55.7966, "lng": 49.1085},
    {"label": "ул. Кремлёвская, 2 (Национальный музей РТ)", "normalized_address": "г. Казань, ул. Кремлёвская, д. 2", "district": "Вахитовский", "lat": 55.7961, "lng": 49.1095},
    {"label": "ул. Пушкина, 86 (Национальная библиотека РТ)", "normalized_address": "г. Казань, ул. Пушкина, д. 86", "district": "Вахитовский", "lat": 55.8007, "lng": 49.1292},
    {"label": "ул. Спартаковская, 2 (ИТ-парк им. Башира Рамеева)", "normalized_address": "г. Казань, ул. Спартаковская, д. 2", "district": "Вахитовский", "lat": 55.7809, "lng": 49.1296},
    {"label": "ул. Петербургская, 52 (ИТ-парк)", "normalized_address": "г. Казань, ул. Петербургская, д. 52", "district": "Вахитовский", "lat": 55.7824, "lng": 49.1342},
    {"label": "Станция метро «Кремлёвская» (пл. Тысячелетия)", "normalized_address": "г. Казань, ст. метро «Кремлёвская», ул. Баумана, д. 2", "district": "Вахитовский", "lat": 55.7959, "lng": 49.1066},
    {"label": "Станция метро «Площадь Тукая» (ул. Пушкина, 2)", "normalized_address": "г. Казань, ст. метро «Площадь Тукая», ул. Пушкина, д. 2", "district": "Вахитовский", "lat": 55.7870, "lng": 49.1221},
    {"label": "Станция метро «Козья слобода» (ул. Декабристов, 83)", "normalized_address": "г. Казань, ст. метро «Козья слобода», ул. Декабристов, д. 83", "district": "Московский", "lat": 55.8169, "lng": 49.0985},
    {"label": "Станция метро «Яшьлек» (ул. Декабристов, 131)", "normalized_address": "г. Казань, ст. метро «Яшьлек», ул. Декабристов, д. 131", "district": "Московский", "lat": 55.8295, "lng": 49.0825},
    {"label": "Станция метро «Северный вокзал» (ул. Воровского, 33)", "normalized_address": "г. Казань, ст. метро «Северный вокзал», ул. Воровского, д. 33", "district": "Московский", "lat": 55.8423, "lng": 49.0807},
    {"label": "Станция метро «Авиастроительная» (ул. Копылова, 1)", "normalized_address": "г. Казань, ст. метро «Авиастроительная», ул. Копылова, д. 1", "district": "Авиастроительный", "lat": 55.8555, "lng": 49.0853},
    {"label": "Станция метро «Суконная слобода» (ул. Петербургская, 72)", "normalized_address": "г. Казань, ст. метро «Суконная слобода», ул. Петербургская, д. 72", "district": "Вахитовский", "lat": 55.7772, "lng": 49.1422},
    {"label": "Станция метро «Аметьево» (ул. Даурская, 12)", "normalized_address": "г. Казань, ст. метро «Аметьево», ул. Даурская, д. 12", "district": "Приволжский", "lat": 55.7647, "lng": 49.1666},
    {"label": "Станция метро «Горки» (ул. Рихарда Зорге, 33)", "normalized_address": "г. Казань, ст. метро «Горки», ул. Рихарда Зорге, д. 33", "district": "Приволжский", "lat": 55.7595, "lng": 49.1904},
    {"label": "Станция метро «Проспект Победы» (ул. Рихарда Зорге, 66)", "normalized_address": "г. Казань, ст. метро «Проспект Победы», ул. Рихарда Зорге, д. 66", "district": "Приволжский", "lat": 55.7498, "lng": 49.2082},
    {"label": "Станция метро «Дубравная» (ул. Юлиуса Фучика, 14)", "normalized_address": "г. Казань, ст. метро «Дубравная», ул. Юлиуса Фучика, д. 14", "district": "Приволжский", "lat": 55.7438, "lng": 49.2189},
    {"label": "Парк «Крылья Советов» (ул. Копылова, 2А)", "normalized_address": "г. Казань, ул. Копылова, д. 2А (Парк «Крылья Советов»)", "district": "Авиастроительный", "lat": 55.8576, "lng": 49.0897},
    {"label": "Лядской сад (ул. Горького, 14)", "normalized_address": "г. Казань, ул. Максима Горького, д. 14 (Лядской сад)", "district": "Вахитовский", "lat": 55.7927, "lng": 49.1337},
    {"label": "Парк «Калейдоскоп» (ул. Сыртлановой, 15)", "normalized_address": "г. Казань, ул. Сыртлановой, д. 15 (Парк «Калейдоскоп»)", "district": "Приволжский", "lat": 55.7478, "lng": 49.1886},
    {"label": "Бульвар «Белые цветы» (ул. Абсалямова, 21)", "normalized_address": "г. Казань, ул. Абсалямова, д. 21 (Бульвар «Белые цветы»)", "district": "Ново-Савиновский", "lat": 55.8211, "lng": 49.1157},
]


class AddressDirectoryUnavailableError(RuntimeError):
    """Raised when the configured address directory cannot be reached."""


def _norm(value: str) -> str:
    cleaned = value.strip().lower().replace("ё", "е")
    cleaned = re.sub(r"[«»\"']", "", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned


def _check_provider_available() -> None:
    mode = os.getenv("ADDRESS_DIRECTORY_MODE", "demo").strip().lower()
    if mode == "unavailable":
        raise AddressDirectoryUnavailableError("Справочник временно недоступен")


def suggest_addresses(query: str, limit: int = 8) -> dict[str, Any]:
    _check_provider_available()
    q = _norm(query)
    if not q:
        return {
            "status": "ok",
            "source": "demo_directory",
            "items": KAZAN_DEMO_ADDRESSES[:limit],
        }

    tokens = [t for t in re.split(r"[\s,.-]+", q) if t]
    scored: list[tuple[int, dict[str, Any]]] = []
    for item in KAZAN_DEMO_ADDRESSES:
        haystack = _norm(f"{item['label']} {item['normalized_address']} {item['district']}")
        if q in haystack:
            scored.append((2, item))
        elif tokens and all(tok in haystack for tok in tokens):
            scored.append((1, item))

    scored.sort(key=lambda pair: (-pair[0], pair[1]["label"]))
    items = [pair[1] for pair in scored[:limit]]
    return {
        "status": "ok" if items else "not_found",
        "source": "demo_directory",
        "items": items,
    }


def verify_address(raw_address: str) -> dict[str, Any]:
    _check_provider_available()
    q = _norm(raw_address)
    if not q:
        return {
            "status": "not_found",
            "found": False,
            "normalized_address": None,
            "source": None,
            "lat": None,
            "lng": None,
        }

    for item in KAZAN_DEMO_ADDRESSES:
        if q == _norm(item["normalized_address"]) or q == _norm(item["label"]):
            return {
                "status": "ok",
                "found": True,
                "normalized_address": item["normalized_address"],
                "source": "demo_directory",
                "lat": item["lat"],
                "lng": item["lng"],
            }

    return {
        "status": "not_found",
        "found": False,
        "normalized_address": None,
        "source": None,
        "lat": None,
        "lng": None,
    }

import os
import tempfile
from datetime import datetime, timedelta, timezone

_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_tmp_db.name}")
os.environ["GIGACHAT_AUTH_KEY"] = ""

from fastapi.testclient import TestClient  # noqa: E402
from httpx import Request, Response  # noqa: E402

from app.main import app  # noqa: E402


def test_live_address_suggestions_create_map_markers_after_publication(monkeypatch):
    monkeypatch.setenv("ADDRESS_DIRECTORY_MODE", "2gis")
    monkeypatch.setenv("DGIS_GEOCODER_API_KEY", "test-key")
    address = "Казань, улица Пушкина, 10"
    attraction = "Казань, ЦПКиО им. М. Горького"
    points = {address: (55.788809, 49.124486), attraction: (55.798721, 49.149933)}
    kazan = [{"type": "city", "name": "Казань"}]

    def fake_geocoder(url, *, params, timeout):
        assert 1 <= params["page_size"] <= 10
        request = Request("GET", url)
        if params["q"] == "Вымышленное место":
            return Response(200, request=request, json={"meta": {"code": 404, "error": {"type": "itemNotFound"}}})
        assert params["city_id"] == "2956110025720010"
        items = [
            {
                "type": "building" if name == address else "attraction",
                "name": name.removeprefix("Казань, "),
                "full_name": name,
                "point": {"lat": lat, "lon": lng},
                "adm_div": kazan,
            }
            for name, (lat, lng) in points.items()
        ]
        if params["q"] == "Пушкина":
            items.append({
                **items[0],
                "full_name": "Верхний Услон, улица Пушкина, 10",
                "adm_div": [{"type": "settlement", "name": "Верхний Услон"}],
            })
        return Response(200, request=request, json={"meta": {"code": 200}, "result": {"items": items}})

    monkeypatch.setattr("app.addresses.httpx.get", fake_geocoder)
    deadline = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()

    with TestClient(app) as client:
        client.post("/api/demo/reset")
        lookup = client.get("/api/addresses/suggest", params={"q": "Пушкина"})
        assert lookup.json()["source"] == "external"
        assert {place["normalized_address"] for place in lookup.json()["items"]} == set(points)
        assert client.get("/api/addresses/suggest", params={"q": "Вымышленное место"}).json()["status"] == "not_found"

        payload = _base_task_payload(
            location_zone=None,
            location_addresses=[address, attraction],
            report_deadline_at=deadline,
        )
        response = client.post("/api/tasks", json=payload)
        assert response.status_code == 201, response.text
        task_id = response.json()["id"]
        expected = [{"label": name, "lat": lat, "lng": lng} for name, (lat, lng) in points.items()]
        assert response.json()["coordinates"] == expected

        # A partial address that was not selected must not silently get somebody else's marker.
        bad = client.post("/api/tasks", json={**payload, "location_addresses": ["Пушкина"]})
        assert bad.status_code == 422

        decision = client.patch(f"/api/tasks/{task_id}/moderate", json={"decision": "approved"})
        assert decision.status_code == 200
        catalog = client.get("/api/tasks", params={"role": "resident"}).json()
        assert next(task for task in catalog if task["id"] == task_id)["coordinates"] == expected

        single = client.post("/api/tasks", json={
            **payload, "location_type": "address", "address_normalized": address,
        })
        assert single.status_code == 201
        assert single.json()["address_verified_source"] == "external"
        assert single.json()["coordinates"] == expected[:1]


def test_street_prefix_suggests_houses_that_can_be_saved(monkeypatch):
    monkeypatch.setenv("ADDRESS_DIRECTORY_MODE", "2gis")
    monkeypatch.setenv("DGIS_GEOCODER_API_KEY", "test-key")
    street = {
        "type": "street",
        "full_name": "Казань, улица Четаева",
        "point": {"lat": 55.820, "lon": 49.138},
        "adm_div": [{"type": "city", "name": "Казань"}],
    }
    houses = [
        {
            **street,
            "type": "building",
            "name": f"улица Четаева, {number}",
            "full_address_name": f"Казань, улица Четаева, {number}",
            "point": {"lat": lat, "lon": 49.138},
        }
        for number, lat in [(10, 55.823), (4, 55.822)]
    ]
    other_city = {**houses[0], "adm_div": [{"type": "city", "name": "Зеленодольск"}]}

    def fake_2gis(url, *, params, timeout):
        if url.endswith("/suggests"):
            assert params["q"] in {"Чета", "Четаева"}
            assert params["region_id"] == "21"
            assert params["suggest_type"] == "address"
            assert params["type"] == "building"
            items = [other_city, street, *houses]
        else:
            assert url.endswith("/items/geocode")
            assert params["city_id"] == "2956110025720010"
            items = [house for house in houses if house["full_address_name"] == params["q"]] or [street]
        return Response(200, request=Request("GET", url), json={"meta": {"code": 200}, "result": {"items": items}})

    monkeypatch.setattr("app.addresses.httpx.get", fake_2gis)
    with TestClient(app) as client:
        for query in ("Чета", "Четаева"):
            lookup = client.get("/api/addresses/suggest", params={"q": query})
            assert lookup.status_code == 200
            assert lookup.json()["source"] == "external"
            assert [item["normalized_address"] for item in lookup.json()["items"]] == [
                house["full_address_name"] for house in houses
            ]

        payload = _base_task_payload(
            location_type="address",
            location_zone=None,
            report_deadline_at=(datetime.now(timezone.utc) + timedelta(days=2)).isoformat(),
        )
        response = client.post("/api/tasks", json={**payload, "address_raw": street["full_name"]})
        assert response.status_code == 422

        chosen = houses[0]
        response = client.post("/api/tasks", json={**payload, "address_normalized": chosen["full_address_name"]})
        assert response.status_code == 201
        assert response.json()["coordinates"] == [{
            "label": chosen["full_address_name"], "lat": chosen["point"]["lat"], "lng": chosen["point"]["lon"],
        }]


def test_fixed_schedule_requires_time_and_deadline_after_end():
    day = (datetime.now(timezone.utc) + timedelta(days=2)).date().isoformat()
    payload = _base_task_payload(
        schedule_mode="fixed",
        event_start_at=f"{day}T10:00+03:00",
        event_end_at=f"{day}T12:00+03:00",
        report_deadline_at=f"{day}T11:00+03:00",
    )
    with TestClient(app) as client:
        invalid_end = client.post("/api/tasks", json=payload)
        assert invalid_end.status_code == 422
        assert "раньше окончания" in invalid_end.json()["detail"]
        no_time = client.post("/api/tasks", json={**payload, "event_start_at": day})
        assert no_time.status_code == 422
        assert "Укажите время" in no_time.json()["detail"]


def test_demo_organizations_have_separate_cabinets():
    with TestClient(app) as client:
        assert client.post("/api/demo/reset").status_code == 200
        organizers = {
            user["name"]: user["id"] for user in client.get("/api/users").json() if user["role"] == "organizer"
        }
        school_id = organizers["Школа 21"]
        bike_id = organizers["Велобюро «Круг»"]
        assert "Дирекция парков и скверов" in organizers

        for organizer_id in (school_id, bike_id):
            tasks = client.get("/api/tasks", params={"role": "organizer", "organizer_id": organizer_id}).json()
            assert {task["organizer_id"] for task in tasks} == {organizer_id}
            submissions = client.get("/api/submissions", params={"organizer_id": organizer_id}).json()
            assert {sub["task_organizer_id"] for sub in submissions} == {organizer_id}
            assert all(sub["status"] == "pending_organizer" for sub in submissions)

        payload = _base_task_payload(
            organizer_id=school_id,
            location_type="online",
            report_deadline_at=(datetime.now(timezone.utc) + timedelta(days=2)).isoformat(),
        )
        response = client.post("/api/tasks", json=payload)
        assert response.status_code == 201
        assert response.json()["organizer_id"] == school_id
        assert client.post("/api/tasks", json={**payload, "organizer_id": 1}).status_code == 422

    with TestClient(app) as client:
        users = client.get("/api/users").json()
        assert [user["id"] for user in users if user["name"] == "Школа 21"] == [school_id]
        assert len(client.get("/api/submissions", params={"organizer_id": school_id}).json()) == 1


def _base_task_payload(**overrides):
    data = {
        "organizer_id": 2,
        "title": "Протестируйте новые турникеты в метро",
        "description": "Помогите оценить скорость и удобство прохода через обновлённые турникеты Казанского метрополитена.",
        "category": "monitoring",
        "location_type": "multi",
        "location_zone": "На любой станции метро Казани, где установлены турникеты нового поколения",
        "schedule_mode": "flexible",
        "report_deadline_at": "2026-12-30T20:00+03:00",
        "duration_minutes": 15,
        "max_participants": 200,
        "steps_instructions": "1. Пройдите через новый турникет.\n2. Оцените скорость срабатывания.\n3. Отправьте отчёт.",
        "training_material": "Оплачивайте проезд банковской картой или транспортной картой на жёлтом считывателе.",
        "criteria": [
            "Указана станция метро Казани",
            "Описан результат прохода через турникет",
            "Приложено фото, если оно обязательно",
        ],
        "points": 100,
        "is_one_time": True,
        "requires_photo": False,
        "verification_mode": "manual",
        "participant_note": "Рекомендуем проходить вне часов пик.",
    }
    data.update(overrides)
    return data


def test_online_task_saved_without_address():
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        payload = _base_task_payload(
            title="Онлайн-оценка расписания автобусов Казани",
            location_type="online",
            address_raw="любой мусор должен очиститься",
            location_zone="зона тоже должна очиститься",
        )
        resp = client.post("/api/tasks", json=payload)
        assert resp.status_code == 201
        task = resp.json()
        assert task["location_type"] == "online"
        assert task["address_normalized"] is None
        assert task["location_zone"] is None
        assert task["status"] == "pending_moderation"


def test_multi_location_stations_only_requires_zone():
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        resp = client.post("/api/tasks", json=_base_task_payload())
        assert resp.status_code == 201
        task = resp.json()
        assert task["location_type"] == "multi"
        assert "станции метро" in task["location_zone"]
        assert task["address_normalized"] is None

        # Empty zone is rejected
        bad = client.post("/api/tasks", json=_base_task_payload(location_zone="   "))
        assert bad.status_code == 422


def test_address_directory_states_found_not_found_and_unavailable():
    with TestClient(app) as client:
        client.post("/api/demo/reset")

        # Suggest works
        sug = client.get("/api/addresses/suggest", params={"q": "Площадь Тукая"})
        assert sug.status_code == 200
        body = sug.json()
        assert body["source"] == "demo_directory"
        assert len(body["items"]) >= 1
        norm_addr = body["items"][0]["normalized_address"]

        # Valid demo directory address is confirmed
        ok = client.post(
            "/api/tasks",
            json=_base_task_payload(
                location_type="address",
                address_raw=norm_addr,
                address_normalized=norm_addr,
                location_zone=None,
            ),
        )
        assert ok.status_code == 201
        assert ok.json()["address_normalized"] == norm_addr
        assert ok.json()["address_verified_source"] == "demo_directory"

        # Unknown address -> 422 "Адрес не найден"
        not_found = client.post(
            "/api/tasks",
            json=_base_task_payload(
                location_type="address",
                address_raw="г. Казань, ул. Вымышленная, д. 999",
                address_normalized=None,
                location_zone=None,
            ),
        )
        assert not_found.status_code == 422
        assert "Адрес не найден" in not_found.json()["detail"]

        # Directory unavailable -> 503 "Справочник временно недоступен"
        os.environ["ADDRESS_DIRECTORY_MODE"] = "unavailable"
        try:
            sug_unavail = client.get("/api/addresses/suggest", params={"q": "Баумана"})
            assert sug_unavail.status_code == 503
            assert "Справочник временно недоступен" in sug_unavail.json()["detail"]

            create_unavail = client.post(
                "/api/tasks",
                json=_base_task_payload(
                    location_type="address",
                    address_raw=norm_addr,
                    location_zone=None,
                ),
            )
            assert create_unavail.status_code == 503
            assert "Справочник временно недоступен" in create_unavail.json()["detail"]
        finally:
            os.environ["ADDRESS_DIRECTORY_MODE"] = "demo"


def test_points_duration_capacity_and_datetime_validation():
    with TestClient(app) as client:
        client.post("/api/demo/reset")

        # 10 000 points accepted
        ok_10k = client.post("/api/tasks", json=_base_task_payload(points=10000))
        assert ok_10k.status_code == 201
        assert ok_10k.json()["points"] == 10000

        # 10 001 and 0 points rejected
        assert client.post("/api/tasks", json=_base_task_payload(points=10001)).status_code == 422
        assert client.post("/api/tasks", json=_base_task_payload(points=0)).status_code == 422
        assert client.post("/api/tasks", json=_base_task_payload(points=-5)).status_code == 422
        assert client.post("/api/tasks", json=_base_task_payload(points=12.5)).status_code == 422

        # Duration & capacity optional (None allowed), negative/zero rejected
        ok_empty = client.post(
            "/api/tasks",
            json=_base_task_payload(duration_minutes=None, max_participants=None),
        )
        assert ok_empty.status_code == 201
        assert ok_empty.json()["duration_minutes"] is None
        assert ok_empty.json()["max_participants"] is None
        assert client.post("/api/tasks", json=_base_task_payload(duration_minutes=0)).status_code == 422
        assert client.post("/api/tasks", json=_base_task_payload(max_participants=-1)).status_code == 422

        # Datetime order: end <= start rejected
        bad_end = client.post(
            "/api/tasks",
            json=_base_task_payload(
                schedule_mode="fixed",
                event_start_at="2026-12-25T12:00+03:00",
                event_end_at="2026-12-25T11:00+03:00",
                report_deadline_at="2026-12-25T20:00+03:00",
            ),
        )
        assert bad_end.status_code == 422

        # Report deadline earlier than event start rejected
        bad_deadline_order = client.post(
            "/api/tasks",
            json=_base_task_payload(
                schedule_mode="fixed",
                event_start_at="2026-12-25T12:00+03:00",
                event_end_at="2026-12-25T13:00+03:00",
                report_deadline_at="2026-12-25T10:00+03:00",
            ),
        )
        assert bad_deadline_order.status_code == 422

        # Past deadline rejected for new tasks
        past_deadline = client.post(
            "/api/tasks",
            json=_base_task_payload(report_deadline_at="2026-12-01T10:00+03:00"),
        )
        assert past_deadline.status_code == 422

        # Impossible calendar date rejected
        bad_calendar = client.post(
            "/api/tasks",
            json=_base_task_payload(report_deadline_at="2026-02-30T10:00+03:00"),
        )
        assert bad_calendar.status_code == 422


def test_photo_enforcement_one_time_idempotency_and_resident_card_sync():
    with TestClient(app) as client:
        client.post("/api/demo/reset")

        # requires_photo rejected for poll and code
        assert (
            client.post(
                "/api/tasks",
                json=_base_task_payload(
                    verification_mode="poll",
                    requires_photo=True,
                    poll_questions=[{"id": "q1", "question": "Оцените?", "options": ["Да", "Нет"]}],
                ),
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/tasks",
                json=_base_task_payload(
                    verification_mode="code",
                    requires_photo=True,
                    offline_codes=["KZN-1"],
                ),
            ).status_code
            == 422
        )

        # Create task requiring photo + full conditions/criteria/training/note
        created = client.post(
            "/api/tasks",
            json=_base_task_payload(
                requires_photo=True,
                photo_requirement_note="На фото должен быть виден экран нового турникета.",
                points=50,
            ),
        )
        assert created.status_code == 201
        task_id = created.json()["id"]

        # Not visible to resident before moderation
        before = client.get("/api/tasks", params={"role": "resident"}).json()
        assert all(t["id"] != task_id for t in before)

        # Approve task -> appears in resident card with exact saved fields
        mod = client.patch(f"/api/tasks/{task_id}/moderate", json={"decision": "approved", "comment": "Ок"})
        assert mod.status_code == 200

        after = client.get("/api/tasks", params={"role": "resident"}).json()
        resident_task = next(t for t in after if t["id"] == task_id)
        assert resident_task["criteria"] == [
            "Указана станция метро Казани",
            "Описан результат прохода через турникет",
            "Приложено фото, если оно обязательно",
        ]
        assert resident_task["requires_photo"] is True
        assert resident_task["photo_requirement_note"] == "На фото должен быть виден экран нового турникета."
        assert resident_task["training_material"] is not None
        assert resident_task["participant_note"] == "Рекомендуем проходить вне часов пик."
        assert resident_task["max_participants"] == 200

        # Submitting without photo is rejected on server (400)
        no_photo = client.post(
            f"/api/tasks/{task_id}/submit",
            data={
                "resident_id": "1",
                "report_text": "Прошёл через новый турникет на станции Площадь Тукая, сработал за 1 секунду.",
            },
        )
        assert no_photo.status_code == 400

        # Submitting with photo succeeds and organizer approves -> +50 points
        with_photo = client.post(
            f"/api/tasks/{task_id}/submit",
            data={
                "resident_id": "1",
                "report_text": "Прошёл через новый турникет на станции Площадь Тукая, сработал за 1 секунду.",
            },
            files={"photo": ("turnstile.png", b"\x89PNG\r\n\x1a\nturnstile-photo-1", "image/png")},
        )
        assert with_photo.status_code == 201
        sub_id = with_photo.json()["submission"]["id"]
        assert with_photo.json()["submission"]["task_criteria"] == resident_task["criteria"]

        first_approve = client.patch(
            f"/api/submissions/{sub_id}/review",
            json={"decision": "approved", "comment": "Отличный отчёт!"},
        )
        assert first_approve.status_code == 200
        assert first_approve.json()["points_awarded"] == 50
        assert first_approve.json()["resident_balance"] == 50

        # Repeated confirmation of the same or second submission leaves balance unchanged (50)
        repeat_approve = client.patch(
            f"/api/submissions/{sub_id}/review",
            json={"decision": "approved", "comment": "Повторный клик"},
        )
        assert repeat_approve.status_code == 200
        assert repeat_approve.json()["points_awarded"] == 0
        assert repeat_approve.json()["resident_balance"] == 50

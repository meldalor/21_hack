import os
import tempfile

_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_tmp_db.name}")
os.environ["GIGACHAT_AUTH_KEY"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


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

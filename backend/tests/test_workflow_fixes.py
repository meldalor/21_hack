import os
import tempfile
import json
from datetime import datetime, timedelta, timezone

import pytest
import httpx

_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_tmp_db.name}")
os.environ["GIGACHAT_AUTH_KEY"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Task  # noqa: E402


def test_resubmitting_same_photo_after_needs_revision_is_not_duplicate(manual_park_task):
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        manual_park_task()
        photo_bytes = b"\x89PNG\r\n\x1a\nsame-photo-for-revision-test"

        # 1. Resident submits report with photo -> routed to organizer
        s1 = client.post(
            "/api/tasks/1/submit",
            data={
                "resident_id": "1",
                "report_text": "Участвовал в субботнике в парке Горького, убрал листву у входа.",
            },
            files={"photo": ("park1.png", photo_bytes, "image/png")},
        )
        assert s1.status_code == 201
        sub1 = s1.json()["submission"]
        assert sub1["status"] == "pending_organizer"
        assert sub1["duplicate_flag"] is False

        # 2. Organizer returns for revision
        rev = client.patch(
            f"/api/submissions/{sub1['id']}/review",
            json={"decision": "needs_revision", "comment": "Укажите, какую именно аллею убрали."},
        )
        assert rev.status_code == 200
        assert rev.json()["submission"]["status"] == "needs_revision"

        # 3. Resident fixes text and attaches THE EXACT SAME photo -> NOT flagged as duplicate!
        s2 = client.post(
            "/api/tasks/1/submit",
            data={
                "resident_id": "1",
                "report_text": "Участвовал в субботнике в парке Горького на центральной аллее у главного входа.",
            },
            files={"photo": ("park1.png", photo_bytes, "image/png")},
        )
        assert s2.status_code == 201
        sub2 = s2.json()["submission"]
        assert sub2["duplicate_flag"] is False
        assert sub2["status"] == "pending_organizer"

        # 4. Another resident (id=4) tries to reuse the SAME photo -> IS flagged as duplicate,
        # and routed to organizer (NOT directly to moderator!)
        s_other = client.post(
            "/api/tasks/1/submit",
            data={
                "resident_id": "4",
                "report_text": "Я тоже якобы убирал центральную аллею парка имени Горького сегодня утром.",
            },
            files={"photo": ("stolen.png", photo_bytes, "image/png")},
        )
        assert s_other.status_code == 201
        sub_other = s_other.json()["submission"]
        assert sub_other["duplicate_flag"] is True
        assert sub_other["status"] == "pending_organizer"


@pytest.mark.parametrize(("recommendation", "confidence", "checks_case", "attach_photo", "enabled", "approved"), [
    ("approve", 0.85, "full", False, True, True),
    ("approve", 0.849, "full", False, True, False),
    ("approve", None, "full", False, True, False),
    ("approve", 0.99, "partial", False, True, False),
    ("approve", 0.99, "uncertain", False, True, False),
    ("approve", 0.99, "full", True, True, False),
    ("needs_revision", 0.99, "full", False, True, False),
    ("approve", 0.99, "full", False, False, False),
])
def test_text_report_auto_approval(monkeypatch, recommendation, confidence, checks_case, attach_photo, enabled, approved):
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        # Older tasks use the legacy mode in storage and share the same report flow.
        with SessionLocal() as db:
            db.get(Task, 4).verification_mode = "ai_assist"
            db.commit()
        tasks = client.get("/api/tasks", params={"role": "resident"}).json()
        task = next(task for task in tasks if task["id"] == 4)
        assert task["verification_mode"] == "manual"
        organizer_id = task["organizer_id"]
        report_setting = f"/api/organizers/{organizer_id}/settings/auto-approval/reports"
        assert client.get(report_setting).json() == {"enabled": True, "min_confidence": 0.85}
        assert client.patch(report_setting, json={"enabled": enabled}).json()["enabled"] is enabled
        assert client.get(report_setting).json()["enabled"] is enabled
        other_id = next(user["id"] for user in client.get("/api/users").json()
                        if user["role"] == "organizer" and user["id"] != organizer_id)
        assert client.get(f"/api/organizers/{other_id}/settings/auto-approval/reports").json()["enabled"] is True
        assert client.get("/api/settings/auto-approval/tasks").json()["enabled"] is True
        checks = [
            {"id": index, "status": "pass", "reason": "Тестовая оценка."}
            for index in range(1, len(task["criteria"][:2]) + 1)
        ]
        if checks_case == "partial":
            checks.pop()
        elif checks_case == "uncertain":
            checks[0]["status"] = "uncertain"
        monkeypatch.setattr("app.moderation._call_gigachat_json", lambda **_: {
            "verdict": recommendation,
            "confidence": confidence,
            "criteria_checks": checks,
        })
        data = {
            "resident_id": "1",
            "report_text": "В сквере на Пушкина главную дорожку расчистили, у бокового входа остался лёд.",
        }
        resp = client.post(
            "/api/tasks/4/submit",
            data=data,
            files={"photo": ("park.png", b"\x89PNG\r\n\x1a\nphoto", "image/png")} if attach_photo else None,
        )
        assert resp.status_code == 201
        sub = resp.json()["submission"]
        assert sub["status"] == ("approved" if approved else "pending_organizer")
        assert sub["task_verification_mode"] == "manual"
        assert sub["auto_processed"] is approved
        assert resp.json()["points_awarded"] == (task["points"] if approved else 0)
        if not enabled:
            assert sub["ai_verdict"] == "approve"
        if approved:
            assert client.post("/api/tasks/4/submit", data=data).status_code == 400
            assert client.get("/api/users/1/profile").json()["user"]["points_balance"] == resp.json()["new_balance"]


@pytest.mark.parametrize("first_response", [
    '{"criteria_checks": [{"id": 1, "status": "pass"',
    '{"criteria_checks": [{"id": 1, "status": "pass"}], "verdict": "approve", "confidence": 0.99}',
])
def test_report_retries_invalid_gigachat_response(monkeypatch, first_response):
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        requests = []
        valid = json.dumps({
            "criteria_checks": [
                {"id": 2, "status": "fail", "reason": "Нет описания состояния дорожек."},
                {"id": 1, "status": "pass", "reason": "Назван сквер."},
            ],
            "verdict": "needs_revision",
            "confidence": 0.9,
        }, ensure_ascii=False)
        responses = iter((first_response, valid))

        def respond(request):
            requests.append(request)
            return httpx.Response(200, json={"choices": [{"message": {"content": next(responses)}}]})

        real_client = httpx.Client
        monkeypatch.setattr("app.moderation._get_gigachat_token", lambda: "test-token")
        monkeypatch.setattr("app.moderation.httpx.Client",
                            lambda **kwargs: real_client(transport=httpx.MockTransport(respond), **kwargs))

        response = client.post("/api/tasks/4/submit", data={
            "resident_id": "1",
            "report_text": "Я был сегодня в маленьком сквере на улице Пушкина.",
        })
        assert response.status_code == 201
        submission = response.json()["submission"]
        assert submission["status"] == "pending_organizer"
        assert submission["ai_verdict"] == "needs_revision"
        checks = next(step for step in submission["ai_trace"] if step["tool"] == "verify_criteria_eval")
        assert checks["detail"].startswith("[gigachat]")
        assert [check["status"] for check in checks["checks"][:2]] == ["pass", "fail"]
        assert len(requests) == 2


def test_task_auto_approval_create_and_resubmit(monkeypatch):
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        model = {
            "verdict": "approve",
            "confidence": 0.85,
            "aspect_checks": [
                {"aspect": aspect, "status": "pass"}
                for aspect in ("Критерии проверки", "Соразмерность баллов", "Согласованность и регламент")
            ],
        }
        monkeypatch.setattr("app.moderation._call_gigachat_json", lambda **_: model)
        payload = {
            "organizer_id": 2,
            "title": "Проверка читаемости схемы входов",
            "description": "Соберите замечания к опубликованной схеме входов.",
            "category": "monitoring",
            "location_type": "online",
            "schedule_mode": "flexible",
            "report_deadline_at": (datetime.now(timezone.utc) + timedelta(days=14)).isoformat(),
            "duration_minutes": 15,
            "steps_instructions": "Откройте схему и найдите на ней главный вход.",
            "criteria": ["Указано, удалось ли найти главный вход"],
            "points": 30,
            "verification_mode": "manual",
        }
        created = client.post("/api/tasks", json=payload)
        assert created.status_code == 201, created.text
        task = created.json()
        assert task["status"] == "approved"
        assert task["auto_moderated"] is True
        assert task["id"] in {item["id"] for item in client.get("/api/tasks?role=resident").json()}

        model["confidence"] = 0.849
        url = f"/api/tasks/{task['id']}"
        updated = client.put(url, json=payload)
        assert updated.status_code == 200
        assert updated.json()["status"] == "pending_moderation"
        assert updated.json()["auto_moderated"] is False
        assert task["id"] not in {item["id"] for item in client.get("/api/tasks?role=resident").json()}

        model["confidence"] = 0.99
        model["aspect_checks"][1]["status"] = "warn"
        assert client.put(url, json=payload).json()["status"] == "pending_moderation"
        model["aspect_checks"][1]["status"] = "pass"
        assert client.put(url, json={**payload, "points": 2500}).json()["status"] == "pending_moderation"

        task_setting = "/api/settings/auto-approval/tasks"
        assert client.get(task_setting).json()["enabled"] is True
        assert client.patch(task_setting, json={"enabled": False}).json()["enabled"] is False
        assert client.get(task_setting).json()["enabled"] is False
        updated = client.put(url, json=payload).json()
        assert updated["status"] == "pending_moderation"
        assert updated["ai_precheck"]["verdict"] == "approve"
        report_setting = f"/api/organizers/{payload['organizer_id']}/settings/auto-approval/reports"
        assert client.get(report_setting).json()["enabled"] is True
        assert client.patch(task_setting, json={"enabled": True}).json()["enabled"] is True
        assert client.put(url, json=payload).json()["auto_moderated"] is True


def test_custom_auto_approval_confidence_threshold(monkeypatch):
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        task_setting = "/api/settings/auto-approval/tasks"
        tasks = client.get("/api/tasks", params={"role": "resident"}).json()
        task4 = next(task for task in tasks if task["id"] == 4)
        organizer_id = task4["organizer_id"]
        other_id = next(
            user["id"]
            for user in client.get("/api/users").json()
            if user["role"] == "organizer" and user["id"] != organizer_id
        )
        report_setting = f"/api/organizers/{organizer_id}/settings/auto-approval/reports"
        other_report_setting = f"/api/organizers/{other_id}/settings/auto-approval/reports"

        # Invalid thresholds / empty payload rejected
        assert client.patch(task_setting, json={}).status_code == 422
        assert client.patch(task_setting, json={"min_confidence": -0.01}).status_code == 422
        assert client.patch(task_setting, json={"min_confidence": 1.01}).status_code == 422
        assert client.patch(task_setting, json={"min_confidence": True}).status_code == 422

        # Lower task threshold to 0.70 -> task with 0.72 confidence auto-approved; report threshold stays 0.85
        assert client.patch(task_setting, json={"min_confidence": 0.70}).json() == {
            "enabled": True,
            "min_confidence": 0.7,
        }
        assert client.get(report_setting).json() == {"enabled": True, "min_confidence": 0.85}

        # Toggling enabled preserves custom threshold
        assert client.patch(task_setting, json={"enabled": False}).json() == {
            "enabled": False,
            "min_confidence": 0.7,
        }
        assert client.patch(task_setting, json={"enabled": True}).json() == {
            "enabled": True,
            "min_confidence": 0.7,
        }

        task_model = {
            "verdict": "approve",
            "confidence": 0.72,
            "aspect_checks": [
                {"aspect": aspect, "status": "pass"}
                for aspect in ("Критерии проверки", "Соразмерность баллов", "Согласованность и регламент")
            ],
        }
        monkeypatch.setattr("app.moderation._call_gigachat_json", lambda **_: task_model)
        task_payload = {
            "organizer_id": organizer_id,
            "title": "Проверка нового порога автоодобрения",
            "description": "Соберите обратную связь по освещению в парке.",
            "category": "monitoring",
            "location_type": "online",
            "schedule_mode": "flexible",
            "report_deadline_at": (datetime.now(timezone.utc) + timedelta(days=14)).isoformat(),
            "duration_minutes": 15,
            "steps_instructions": "Пройдите по дорожке и опишите состояние фонарей.",
            "criteria": ["Указано состояние освещения на центральной дорожке"],
            "points": 30,
            "verification_mode": "manual",
        }
        created = client.post("/api/tasks", json=task_payload)
        assert created.status_code == 201
        assert created.json()["auto_moderated"] is True

        # Raise task threshold to 0.95 -> 0.90 is no longer auto-approved
        assert client.patch(task_setting, json={"min_confidence": 0.95}).json()["min_confidence"] == 0.95
        task_model["confidence"] = 0.90
        updated = client.put(f"/api/tasks/{created.json()['id']}", json=task_payload)
        assert updated.status_code == 200
        assert updated.json()["auto_moderated"] is False
        assert updated.json()["status"] == "pending_moderation"

        # Organizer-specific report threshold: raise to 0.92, other organizer stays at 0.85
        assert client.patch(report_setting, json={"min_confidence": 0.92}).json() == {
            "enabled": True,
            "min_confidence": 0.92,
        }
        assert client.get(other_report_setting).json() == {"enabled": True, "min_confidence": 0.85}

        checks = [
            {"id": index, "status": "pass", "reason": "Ок."}
            for index in range(1, len(task4["criteria"][:2]) + 1)
        ]
        report_model = {"verdict": "approve", "confidence": 0.90, "criteria_checks": checks}
        monkeypatch.setattr("app.moderation._call_gigachat_json", lambda **_: report_model)
        data = {
            "resident_id": "1",
            "report_text": "В сквере на Пушкина дорожка расчищена, на входе немного скользко.",
        }
        sub_below = client.post("/api/tasks/4/submit", data=data)
        assert sub_below.status_code == 201
        assert sub_below.json()["submission"]["status"] == "pending_organizer"
        assert sub_below.json()["submission"]["auto_processed"] is False

        # Lower organizer threshold to 0.65 -> report with 0.90 confidence is auto-approved
        assert client.patch(report_setting, json={"min_confidence": 0.65}).json()["min_confidence"] == 0.65
        sub_above = client.post(
            "/api/tasks/4/submit",
            data={
                "resident_id": "4",
                "report_text": "Проверил скамейки и урны на Черном озере: порядок соблюдён, мусора нет.",
            },
        )
        assert sub_above.status_code == 201
        assert sub_above.json()["submission"]["status"] == "approved"
        assert sub_above.json()["submission"]["auto_processed"] is True


def test_perceptual_photo_duplicate_detection():
    from io import BytesIO
    from PIL import Image, ImageDraw

    def _make_scene(variant: str) -> bytes:
        img = Image.new("RGB", (240, 180), (220, 235, 245))
        draw = ImageDraw.Draw(img)
        if variant == "different":
            draw.rectangle([10, 10, 230, 60], fill=(30, 40, 120))
            draw.ellipse([150, 90, 220, 160], fill=(220, 180, 40))
            draw.polygon([(20, 170), (90, 70), (140, 170)], fill=(180, 50, 50))
        else:
            # Asymmetric park scene so dHash has strong structure
            draw.rectangle([0, 110, 240, 180], fill=(60, 140, 70))
            draw.rectangle([30, 40, 85, 130], fill=(120, 75, 45))
            draw.ellipse([15, 15, 100, 75], fill=(35, 115, 50))
            draw.rectangle([155, 65, 220, 140], fill=(200, 90, 60))
        buf = BytesIO()
        if variant == "recompressed":
            # Slight crop (3%) + JPEG recompression -> different SHA-256, near-identical dHash
            cropped = img.crop((4, 3, 236, 177)).resize((220, 165))
            cropped.save(buf, format="JPEG", quality=60)
        else:
            img.save(buf, format="PNG")
        return buf.getvalue()

    orig_png = _make_scene("original")
    recompressed_jpg = _make_scene("recompressed")
    different_png = _make_scene("different")

    with TestClient(app) as client:
        client.post("/api/demo/reset")
        r1 = client.post(
            "/api/tasks/4/submit",
            data={
                "resident_id": "1",
                "report_text": "Убрали листву вдоль главной аллеи сквера на Пушкина и сложили в мешки.",
            },
            files={"photo": ("park.png", orig_png, "image/png")},
        )
        assert r1.status_code == 201
        assert r1.json()["submission"]["duplicate_flag"] is False

        # Recompressed & slightly cropped JPEG of the same photo by another resident -> caught by dHash
        r2 = client.post(
            "/api/tasks/4/submit",
            data={
                "resident_id": "4",
                "report_text": "Принял участие в обходе сквера, очистил дорожки и приложил фотографию.",
            },
            files={"photo": ("park_tg.jpg", recompressed_jpg, "image/jpeg")},
        )
        assert r2.status_code == 201
        sub2 = r2.json()["submission"]
        assert sub2["duplicate_flag"] is True
        assert sub2["ai_verdict"] == "duplicate_detected"
        assert any("dHash" in step.get("detail", "") for step in sub2["ai_trace"])

        # Return duplicate report for revision, then submit a completely different photo -> not flagged as duplicate
        rev = client.patch(
            f"/api/submissions/{sub2['id']}/review",
            json={"decision": "needs_revision", "comment": "Приложите оригинальное фото."},
        )
        assert rev.status_code == 200
        r3 = client.post(
            "/api/tasks/4/submit",
            data={
                "resident_id": "4",
                "report_text": "Загружаю отдельное свежее фото другого участка сквера после обхода.",
            },
            files={"photo": ("other.png", different_png, "image/png")},
        )
        assert r3.status_code == 201
        assert r3.json()["submission"]["duplicate_flag"] is False


def test_csv_export_includes_tasks_and_submissions():
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        before = client.get("/api/stats/export.csv")
        assert before.status_code == 200
        assert "text/csv" in before.headers["content-type"]
        assert before.headers.get("cache-control") == "no-store"
        body_before = before.content.decode("utf-8-sig")
        assert "Сводка платформы;Значение" in body_before
        assert "Заявки на задания" in body_before
        assert "Отчёты жителей" in body_before
        assert "\n3;" in body_before and ";pending_moderation;" in body_before

        # Manually approve pending task #3 -> immediately reflected in CSV export
        mod = client.patch("/api/tasks/3/moderate", json={"decision": "approved", "comment": "Одобрено вручную."})
        assert mod.status_code == 200

        after = client.get("/api/stats/export.csv")
        assert after.status_code == 200
        body_after = after.content.decode("utf-8-sig")
        task3_line = next(line for line in body_after.splitlines() if line.startswith("3;"))
        assert ";approved;" in task3_line
        assert "Одобрено вручную." in task3_line


def test_organizer_edit_resends_to_moderation_and_complete_closes_task():
    with TestClient(app) as client:
        client.post("/api/demo/reset")

        # Edit an already approved task (id=1) -> must return to pending_moderation
        edit_resp = client.put(
            "/api/tasks/1",
            json={
                "organizer_id": 2,
                "title": "Субботник в парке имени Горького (обновлено)",
                "description": "Обновлённое описание субботника в парке Горького.",
                "category": "subbotnik",
                "location_type": "address",
                "address_raw": "Парк имени Горького (ул. Николая Ершова, 5)",
                "schedule_mode": "fixed",
                "event_start_at": "2026-12-20T10:00+03:00",
                "event_end_at": "2026-12-20T11:30+03:00",
                "report_deadline_at": "2026-12-20T20:00+03:00",
                "duration_minutes": 60,
                "max_participants": 80,
                "steps_instructions": "Придите в 10:00 и помогите убрать аллею.",
                "criteria": ["Указан участок парка", "Описан результат"],
                "points": 25,
                "is_one_time": True,
                "requires_photo": False,
                "verification_mode": "manual",
            },
        )
        assert edit_resp.status_code == 200
        assert edit_resp.json()["status"] == "pending_moderation"

        # Hidden from resident until re-approved
        res_ids = {t["id"] for t in client.get("/api/tasks", params={"role": "resident", "resident_id": 1}).json()}
        assert 1 not in res_ids

        # Re-approve -> resident 1 starts & submits report (in review), resident 4 only starts
        client.patch("/api/tasks/1/moderate", json={"decision": "approved", "comment": "Ок"})
        client.post("/api/tasks/1/start", json={"resident_id": 1})
        client.post("/api/tasks/1/start", json={"resident_id": 4})
        client.post(
            "/api/tasks/1/submit",
            data={
                "resident_id": "1",
                "report_text": "Убрал центральную аллею парка имени Горького и вынес мешки к точке сбора.",
            },
        )

        # Organizer marks task as completed
        comp = client.patch("/api/tasks/1/complete")
        assert comp.status_code == 200
        assert comp.json()["status"] == "completed"

        # Editing completed task is rejected
        assert client.put("/api/tasks/1", json=edit_resp.json()).status_code in (400, 422)

        # Completed task disappears from catalog and blocks new starts
        res_ids_after = {t["id"] for t in client.get("/api/tasks", params={"role": "resident", "resident_id": 4}).json()}
        assert 1 not in res_ids_after
        assert client.post("/api/tasks/1/start", json={"resident_id": 4}).status_code == 400

        # Resident 1's submitted report stays in "in_review"; Resident 4 (no report) moves to "archive"
        p1 = client.get("/api/participations", params={"resident_id": 1}).json()
        assert p1["counts"]["in_review"] == 1
        p4 = client.get("/api/participations", params={"resident_id": 4}).json()
        assert p4["counts"]["archive"] == 1
        assert p4["archive"][0]["effective_status"] == "expired"


def test_resident_catalog_hides_completed_one_time_and_active_tasks(park_poll_answers):
    with TestClient(app) as client:
        client.post("/api/demo/reset")

        # Initially task 2 (one-time poll) is in catalog for both resident 1 and resident 4
        cat1_before = {t["id"] for t in client.get("/api/tasks", params={"role": "resident", "resident_id": 1}).json()}
        assert 2 in cat1_before

        # Resident 1 starts and completes task 2 (auto-approved poll -> archive)
        client.post("/api/tasks/2/start", json={"resident_id": 1})
        client.post(
            "/api/tasks/2/submit",
            data={
                "resident_id": "1",
                "poll_answers": park_poll_answers(client),
            },
        )

        # Task 2 MUST NOT appear in resident 1's catalog, only in their archive
        cat1_after = {t["id"] for t in client.get("/api/tasks", params={"role": "resident", "resident_id": 1}).json()}
        assert 2 not in cat1_after

        p1 = client.get("/api/participations", params={"resident_id": 1}).json()
        assert any(item["task_id"] == 2 for item in p1["archive"])

        # Task 2 is STILL available in catalog for resident 4
        cat4 = {t["id"] for t in client.get("/api/tasks", params={"role": "resident", "resident_id": 4}).json()}
        assert 2 in cat4


def test_pre_submission_validation_blocks_invalid_tasks_and_reports(manual_park_task):
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        manual_park_task()

        base_task = {
            "organizer_id": 2,
            "title": "Проверка детских площадок",
            "description": "Помогите оценить состояние детских площадок во дворах города.",
            "category": "monitoring",
            "location_type": "online",
            "schedule_mode": "flexible",
            "report_deadline_at": "2026-12-30T20:00+03:00",
            "steps_instructions": "Осмотрите площадку и отправьте подробный текстовый отчёт.",
            "criteria": ["Описано состояние качелей и покрытия"],
            "points": 20,
            "is_one_time": True,
            "verification_mode": "manual",
        }

        # Task pre-validation: too short title/description/steps/criteria
        assert client.post("/api/tasks", json={**base_task, "title": "Тест"}).status_code == 422
        assert client.post("/api/tasks", json={**base_task, "description": "Коротко"}).status_code == 422
        assert client.post("/api/tasks", json={**base_task, "steps_instructions": "Сделай"}).status_code == 422
        assert client.post("/api/tasks", json={**base_task, "criteria": ["Ок"]}).status_code == 422

        # Task pre-validation: direct personal data blocked before saving/LLM
        assert (
            client.post("/api/tasks", json={**base_task, "description": "Пишите на почту test@example.com для деталей."}).status_code
            == 422
        )
        assert (
            client.post("/api/tasks", json={**base_task, "participant_note": "Звоните +7 (999) 123-45-67 на входе."}).status_code
            == 422
        )
        # Normal civic phrasing ("выставка", "паспорт брать не нужно") is NOT false-blocked by stop-words
        civic_ok = client.post(
            "/api/tasks",
            json={
                **base_task,
                "title": "Посетите выставку в музее Казани",
                "participant_note": "Вход свободный, паспорт брать не нужно.",
            },
        )
        assert civic_ok.status_code == 201

        # Semantic spam/ad is flagged by moderation agent (not brittle stop-word form block)
        spam_task = client.post("/api/tasks", json={**base_task, "title": "Реклама онлайн казино Казани"})
        assert spam_task.status_code == 201
        assert spam_task.json()["ai_precheck"]["verdict"] == "needs_fix"
        assert spam_task.json()["ai_precheck"]["risk_level"] == "high"

        # Task pre-validation: poll requires valid question and >= 2 unique options; code requires unique >=3 char codes
        assert (
            client.post(
                "/api/tasks",
                json={**base_task, "verification_mode": "poll", "poll_questions": []},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/tasks",
                json={
                    **base_task,
                    "verification_mode": "poll",
                    "poll_questions": [{"id": "q1", "question": "Нравится?", "options": ["Да", "да"]}],
                },
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/tasks",
                json={**base_task, "verification_mode": "code", "offline_codes": ["KZN-1", "kzn-1"]},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/tasks",
                json={**base_task, "verification_mode": "code", "offline_codes": ["AB"]},
            ).status_code
            == 422
        )

        # Report pre-validation: repeated chars, personal data, non-image photo, short code
        assert (
            client.post("/api/tasks/1/submit", data={"resident_id": "1", "report_text": "aaaaaaaaaaaaaaaaaaaaaaaaa"}).status_code
            == 422
        )
        assert (
            client.post(
                "/api/tasks/1/submit",
                data={"resident_id": "1", "report_text": "Убрал парк, мой телефон 89171234567 для связи."},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/tasks/1/submit",
                data={
                    "resident_id": "1",
                    "report_text": "Убрал центральную аллею парка имени Горького и вынес мусор.",
                },
                files={"photo": ("notes.txt", b"plain text", "text/plain")},
            ).status_code
            == 422
        )
        client.patch("/api/tasks/3/moderate", json={"decision": "approved", "comment": "Ок"})
        assert (
            client.post("/api/tasks/3/submit", data={"resident_id": "1", "submitted_code": " "}).status_code
            == 422
        )


def test_agent_decomposition_checks_for_tasks_and_reports():
    with TestClient(app) as client:
        client.post("/api/demo/reset")

        # 1. Seeded moderator queue & organizer reports all include structured agent checks
        mod_tasks = client.get("/api/tasks", params={"role": "moderator"}).json()
        pending = [t for t in mod_tasks if t["status"] == "pending_moderation"]
        assert len(pending) >= 4
        for t in pending:
            assert t["ai_precheck"] is not None
            audit_step = next(s for s in t["ai_precheck"]["trace"] if s["tool"] == "policy_and_clarity_audit")
            assert len(audit_step.get("checks", [])) == 3
        risk_levels = {t["ai_precheck"]["risk_level"] for t in pending}
        assert {"low", "medium", "high"}.issubset(risk_levels)

        seeded_subs = client.get("/api/submissions").json()
        assert len(seeded_subs) >= 2
        for s in seeded_subs:
            assert s["ai_summary"]
            eval_step = next(st for st in s["ai_trace"] if st["tool"] == "verify_criteria_eval")
            assert len(eval_step.get("checks", [])) >= 2

        # 2. High-points short online task triggers warning on points reasonableness axis
        high_pts = client.post(
            "/api/tasks",
            json={
                "organizer_id": 2,
                "title": "Короткий онлайн-тест интерфейса",
                "description": "Проверьте главную страницу портала и опишите впечатления.",
                "category": "monitoring",
                "location_type": "online",
                "schedule_mode": "flexible",
                "report_deadline_at": "2026-12-30T20:00+03:00",
                "duration_minutes": 10,
                "steps_instructions": "Откройте главную страницу и напишите короткий отзыв.",
                "criteria": ["Указан проверенный раздел", "Описаны найденные недочёты"],
                "points": 3000,
                "is_one_time": True,
                "verification_mode": "manual",
            },
        )
        assert high_pts.status_code == 201
        pre = high_pts.json()["ai_precheck"]
        audit = next(s for s in pre["trace"] if s["tool"] == "policy_and_clarity_audit")
        pts_axis = next(c for c in audit["checks"] if "балл" in c["label"].lower())
        assert pts_axis["status"] == "warn"
        assert pre["risk_level"] == "medium"

        # 3. Resident report verification produces explicit criterion decomposition + per-criterion checks
        sub_resp = client.post(
            "/api/tasks/4/submit",
            data={
                "resident_id": "1",
                "report_text": "Проверил дорожки в парке имени Горького после снегопада: главная аллея расчищена полностью, у входа есть небольшая наледь.",
            },
        )
        assert sub_resp.status_code == 201
        trace = sub_resp.json()["submission"]["ai_trace"]
        tools = [st["tool"] for st in trace]
        assert "decompose_task_criteria" in tools
        assert "verify_criteria_eval" in tools
        eval_step = next(st for st in trace if st["tool"] == "verify_criteria_eval")
        assert len(eval_step["checks"]) == 3
        assert any(c["status"] == "uncertain" for c in eval_step["checks"])

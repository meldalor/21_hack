import json
import os
import tempfile
from concurrent.futures import ThreadPoolExecutor

# Use an isolated temporary SQLite database and offline fallback for fast deterministic tests
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db.name}"
os.environ["GIGACHAT_AUTH_KEY"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


def test_full_hackathon_case2_flow(manual_park_task, park_poll_answers):
    with TestClient(app) as client:
        # Always start from clean demo seed
        r = client.post("/api/demo/reset")
        assert r.status_code == 200
        manual_park_task()

        # 1. Resident sees only approved tasks (id 1, 2, 4); pending task 3 is hidden
        res_tasks = client.get("/api/tasks", params={"role": "resident"}).json()
        res_ids = {t["id"] for t in res_tasks}
        assert {1, 2, 4}.issubset(res_ids)
        assert 3 not in res_ids

        # 2. Organizer creates a new task -> hidden until moderated -> returned with reason -> fixed -> approved
        create_resp = client.post(
            "/api/tasks",
            json={
                "organizer_id": 2,
                "title": "Посадка деревьев в парке Победы",
                "description": "Весенне-осенняя высадка саженцев вдоль аллеи.",
                "category": "subbotnik",
                "location_type": "address",
                "address_raw": "Парк Победы (пр. Ямашева, 43)",
                "schedule_mode": "fixed",
                "event_start_at": "2026-12-29T10:00+03:00",
                "event_end_at": "2026-12-29T12:00+03:00",
                "report_deadline_at": "2026-12-29T20:00+03:00",
                "duration_minutes": 60,
                "steps_instructions": "Придите к главному входу, получите саженец и отправьте отчёт.",
                "criteria": ["Посажен саженец в указанной зоне", "Описан участок аллеи"],
                "conditions": "Посадите саженец и отправьте краткий отчёт с описанием участка.",
                "points": 20,
                "is_one_time": True,
                "verification_mode": "manual",
            },
        )
        assert create_resp.status_code == 201
        new_task = create_resp.json()
        new_task_id = new_task["id"]
        assert new_task["status"] == "pending_moderation"
        assert new_task["ai_precheck"] is not None
        assert len(new_task["ai_precheck"]["trace"]) >= 3

        # Not visible to resident before moderation
        res_ids = {t["id"] for t in client.get("/api/tasks", params={"role": "resident"}).json()}
        assert new_task_id not in res_ids

        # Reject without comment -> 400
        bad_rej = client.patch(f"/api/tasks/{new_task_id}/moderate", json={"decision": "rejected", "comment": ""})
        assert bad_rej.status_code == 400

        # Moderator returns with reason
        rej_resp = client.patch(
            f"/api/tasks/{new_task_id}/moderate",
            json={"decision": "rejected", "comment": "Уточните точку сбора у входа в парк."},
        )
        assert rej_resp.status_code == 200
        assert rej_resp.json()["status"] == "rejected"

        # Organizer updates & resubmits -> moderator approves -> visible to resident
        upd_resp = client.put(
            f"/api/tasks/{new_task_id}",
            json={
                "organizer_id": 2,
                "title": "Посадка деревьев в парке Победы",
                "description": "Сбор у главного входа в 10:00, инвентарь выдаётся.",
                "category": "subbotnik",
                "location_type": "address",
                "address_raw": "Парк Победы (пр. Ямашева, 43)",
                "schedule_mode": "fixed",
                "event_start_at": "2026-12-29T10:00+03:00",
                "event_end_at": "2026-12-29T12:00+03:00",
                "report_deadline_at": "2026-12-29T20:00+03:00",
                "duration_minutes": 60,
                "steps_instructions": "Придите к главному входу в 10:00, посадите саженец и отправьте отчёт.",
                "criteria": ["Посажен саженец в указанной зоне", "Описан участок аллеи"],
                "conditions": "Посадите саженец и отправьте краткий отчёт с описанием участка.",
                "points": 20,
                "is_one_time": True,
                "verification_mode": "manual",
            },
        )
        assert upd_resp.status_code == 200
        assert upd_resp.json()["status"] == "pending_moderation"

        app_resp = client.patch(
            f"/api/tasks/{new_task_id}/moderate",
            json={"decision": "approved", "comment": "Отлично, согласовано."},
        )
        assert app_resp.status_code == 200
        res_ids = {t["id"] for t in client.get("/api/tasks", params={"role": "resident"}).json()}
        assert new_task_id in res_ids

        # 3. Subbotnik (+25): too short / low-effort report is blocked BEFORE submission (422)
        incomplete = client.post(
            "/api/tasks/1/submit",
            data={"resident_id": "1", "report_text": "был"},
        )
        assert incomplete.status_code == 422

        # Valid report with photo -> goes to organizer -> organizer approves -> +25 points
        sample_photo = b"\x89PNG\r\n\x1a\nfake-image-bytes-kazan-park-2026"
        valid_sub = client.post(
            "/api/tasks/1/submit",
            data={
                "resident_id": "1",
                "report_text": "Принял участие в субботнике в парке Горького, убрал листву и мусор вдоль центральной аллеи.",
            },
            files={"photo": ("park.png", sample_photo, "image/png")},
        )
        assert valid_sub.status_code == 201
        sub_id = valid_sub.json()["submission"]["id"]
        assert valid_sub.json()["submission"]["status"] == "pending_organizer"
        assert valid_sub.json()["submission"]["photo_hash"] is not None

        # Duplicate submission while already in review -> blocked (400)
        dup_active = client.post(
            "/api/tasks/1/submit",
            data={
                "resident_id": "1",
                "report_text": "Пытаюсь отправить второй отчёт, пока первый ещё проверяется организатором.",
            },
        )
        assert dup_active.status_code == 400

        review_ok = client.patch(
            f"/api/submissions/{sub_id}/review",
            json={"decision": "approved", "comment": "Спасибо за участие!"},
        )
        assert review_ok.status_code == 200
        assert review_ok.json()["points_awarded"] == 25
        assert review_ok.json()["resident_balance"] == 25

        # Repeat submission on completed one-time task -> blocked (400), balance unchanged
        repeat_sub = client.post(
            "/api/tasks/1/submit",
            data={
                "resident_id": "1",
                "report_text": "Дополнительный повторный отчёт об участии в субботнике в парке Горького.",
            },
        )
        assert repeat_sub.status_code == 400

        # Duplicate photo upload by another resident -> caught by SHA-256 anti-fraud -> routed to organizer
        dup_photo_sub = client.post(
            "/api/tasks/1/submit",
            data={
                "resident_id": "4",
                "report_text": "Отправляю подробный отчёт по уборке парка имени Горького с чужой фотографией.",
            },
            files={"photo": ("park_copy.png", sample_photo, "image/png")},
        )
        assert dup_photo_sub.status_code == 201
        assert dup_photo_sub.json()["submission"]["status"] == "pending_organizer"
        assert dup_photo_sub.json()["submission"]["duplicate_flag"] is True

        # Organizer escalates suspicious duplicate to moderator
        dup_sub_id = dup_photo_sub.json()["submission"]["id"]
        esc = client.patch(
            f"/api/submissions/{dup_sub_id}/review",
            json={"decision": "escalated_moderator", "comment": "Спорный дубль фото, нужна проверка модератора."},
        )
        assert esc.status_code == 200
        assert esc.json()["submission"]["status"] == "escalated_moderator"

        # 4. Embedded mini-poll (+5): incomplete blocked (422); complete auto-approves; repeat blocked (400)
        bad_poll = client.post(
            "/api/tasks/2/submit",
            data={"resident_id": "1", "poll_answers": json.dumps({"q1": "Парк имени Горького"})},
        )
        assert bad_poll.status_code == 422

        good_poll = client.post(
            "/api/tasks/2/submit",
            data={
                "resident_id": "1",
                "poll_answers": park_poll_answers(client),
            },
        )
        assert good_poll.status_code == 201
        assert good_poll.json()["submission"]["status"] == "approved"
        assert good_poll.json()["submission"]["auto_processed"] is True
        assert good_poll.json()["points_awarded"] == 5
        assert good_poll.json()["new_balance"] == 30

        # Repeat poll on completed one-time task -> blocked (400), balance still 30
        repeat_poll = client.post(
            "/api/tasks/2/submit",
            data={
                "resident_id": "1",
                "poll_answers": park_poll_answers(client),
            },
        )
        assert repeat_poll.status_code == 400

        # 5. Redeem 25 points for coffee reward -> balance becomes 5, promo & QR saved
        redeem_ok = client.post("/api/rewards/1/redeem", json={"user_id": 1})
        assert redeem_ok.status_code == 200
        assert redeem_ok.json()["new_balance"] == 5
        assert redeem_ok.json()["remaining_stock"] == 4
        assert redeem_ok.json()["user_reward"]["promo_code"].startswith("KZN-BAUMAN-")

        # Insufficient balance (40 points needed, 5 available) -> 400, balance unchanged
        redeem_poor = client.post("/api/rewards/2/redeem", json={"user_id": 1})
        assert redeem_poor.status_code == 400

        # Out of stock (stock == 0) -> 400, balance unchanged
        redeem_oos = client.post("/api/rewards/3/redeem", json={"user_id": 1})
        assert redeem_oos.status_code == 400

        profile = client.get("/api/users/1/profile").json()
        assert profile["user"]["points_balance"] == 5
        assert len(profile["rewards"]) == 1

        # 6. Offline one-time code flow: approve task 3 -> bad code rejected -> valid code auto-approved -> reuse rejected
        client.patch("/api/tasks/3/moderate", json={"decision": "approved", "comment": "Ок"})
        bad_code = client.post(
            "/api/tasks/3/submit",
            data={"resident_id": "1", "submitted_code": "WRONG-999"},
        )
        assert bad_code.json()["submission"]["status"] == "rejected"

        ok_code = client.post(
            "/api/tasks/3/submit",
            data={"resident_id": "1", "submitted_code": "PARK-FEST-101"},
        )
        assert ok_code.json()["submission"]["status"] == "approved"
        assert ok_code.json()["points_awarded"] == 30
        assert ok_code.json()["new_balance"] == 35

        reused_code = client.post(
            "/api/tasks/3/submit",
            data={"resident_id": "4", "submitted_code": "PARK-FEST-101"},
        )
        assert reused_code.json()["submission"]["status"] == "rejected"
        assert reused_code.json()["submission"]["ai_verdict"] == "code_already_used"

        # 7. The organizer confirms a text report and awards the points (task 4)
        ai_sub = client.post(
            "/api/tasks/4/submit",
            data={
                "resident_id": "1",
                "report_text": "Проверил дорожки в сквере на улице Пушкина после снегопада: центральную дорожку расчистили, у бокового входа остался лёд.",
            },
        )
        assert ai_sub.status_code == 201
        assert ai_sub.json()["submission"]["status"] == "pending_organizer"
        assert ai_sub.json()["submission"]["auto_processed"] is False
        assert ai_sub.json()["points_awarded"] == 0
        reviewed = client.patch(
            f"/api/submissions/{ai_sub.json()['submission']['id']}/review",
            json={"decision": "approved"},
        )
        assert reviewed.status_code == 200
        assert reviewed.json()["points_awarded"] == 15

        # 8. Auto-approve endpoint is removed; new tasks always require manual moderation
        removed_toggle = client.patch("/api/settings/auto-approve", json={"enabled": True})
        assert removed_toggle.status_code == 404

        new_task = client.post(
            "/api/tasks",
            json={
                "organizer_id": 2,
                "title": "Экологический сбор батареек в библиотеке",
                "description": "Принесите использованные батарейки в пункт приёма.",
                "category": "subbotnik",
                "location_type": "address",
                "address_raw": "ул. Пушкина, 86 (Национальная библиотека РТ)",
                "schedule_mode": "flexible",
                "report_deadline_at": "2026-12-30T20:00+03:00",
                "duration_minutes": 15,
                "steps_instructions": "Принесите батарейки в экоконтейнер и отправьте текстовый отчёт.",
                "criteria": ["Батарейки сданы в контейнер", "Указан адрес пункта"],
                "conditions": "Сдайте батарейки в контейнер и напишите краткий отчёт с адресом пункта.",
                "points": 15,
                "is_one_time": True,
                "verification_mode": "ai_assist",
            },
        )
        assert new_task.status_code == 201
        assert new_task.json()["status"] == "pending_moderation"
        assert new_task.json()["verification_mode"] == "manual"
        assert "auto_moderated" not in new_task.json()

        # 9. Moderation stats reflect automation & caught duplicates (without auto-approve fields)
        stats = client.get("/api/stats").json()
        assert stats["total_submissions"] >= 7
        assert stats["auto_processed_submissions"] == 4
        assert stats["duplicates_caught"] >= 2
        assert "auto_approve_safe_tasks" not in stats
        assert "auto_moderated_tasks" not in stats


def test_shop_debits_the_balance_and_stock_for_only_one_affordable_order(park_poll_answers):
    with TestClient(app) as client:
        assert client.post("/api/demo/reset").status_code == 200
        postcard = next(reward for reward in client.get("/api/rewards").json() if reward["category"] == "postcard")
        poll = client.post(
            "/api/tasks/2/submit",
            data={
                "resident_id": "1",
                "poll_answers": park_poll_answers(client),
            },
        )
        assert poll.status_code == 201
        assert poll.json()["new_balance"] == postcard["cost_points"] == 5

        with ThreadPoolExecutor(max_workers=2) as pool:
            requests = [
                pool.submit(client.post, f"/api/rewards/{postcard['id']}/redeem", json={"user_id": 1})
                for _ in range(2)
            ]
            responses = [request.result() for request in requests]

        assert sorted(response.status_code for response in responses) == [200, 400]
        receipt = next(response.json() for response in responses if response.status_code == 200)
        assert receipt["new_balance"] == 0
        assert receipt["remaining_stock"] == postcard["stock"] - 1
        assert receipt["user_reward"]["promo_code"].startswith("KZN-POSTCARD-")

        profile = client.get("/api/users/1/profile").json()
        assert profile["user"]["points_balance"] == 0
        assert len(profile["rewards"]) == 1
        assert profile["rewards"][0]["qr_payload"] == receipt["user_reward"]["qr_payload"]

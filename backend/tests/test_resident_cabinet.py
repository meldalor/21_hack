import json
import os
import tempfile

_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_tmp_db.name}")
os.environ["GIGACHAT_AUTH_KEY"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Task  # noqa: E402


def test_resident_participation_lifecycle_and_idempotency(manual_park_task):
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        manual_park_task()

        # Pending task 3 is hidden from catalog and cannot be started
        catalog = client.get("/api/tasks", params={"role": "resident"}).json()
        assert all(t["id"] != 3 for t in catalog)
        assert client.post("/api/tasks/3/start", json={"resident_id": 1}).status_code == 400

        # Coordinates present for address & multi-point tasks, empty for online
        subbotnik = next(t for t in catalog if t["id"] == 1)
        online_poll = next(t for t in catalog if t["id"] == 2)
        multi_point = next(t for t in catalog if t["location_type"] == "multi" and t["coordinates"])
        assert len(subbotnik["coordinates"]) == 1
        assert online_poll["coordinates"] == []
        assert len(multi_point["coordinates"]) == 2

        # A blank report is a form error and must not start participation or create a submission.
        empty_report = client.post("/api/tasks/1/submit", data={"resident_id": "1", "report_text": "   "})
        assert empty_report.status_code == 422
        assert client.get("/api/tasks/1", params={"resident_id": 1}).json()["participation"] is None

        # Start task 1 -> appears in "in_progress"; repeated start is idempotent
        s1 = client.post("/api/tasks/1/start", json={"resident_id": 1})
        assert s1.status_code == 200
        assert s1.json()["already_started"] is False
        assert s1.json()["participation"]["bucket"] == "in_progress"
        assert s1.json()["participation"]["effective_status"] == "in_progress"

        s2 = client.post("/api/tasks/1/start", json={"resident_id": 1})
        assert s2.status_code == 200
        assert s2.json()["already_started"] is True
        assert s2.json()["participation"]["id"] == s1.json()["participation"]["id"]

        # Persists across reload (GET /api/participations) and isolated per resident
        parts_u1 = client.get("/api/participations", params={"resident_id": 1}).json()
        assert len(parts_u1["in_progress"]) == 1
        assert parts_u1["in_progress"][0]["task_id"] == 1

        parts_u4 = client.get("/api/participations", params={"resident_id": 4}).json()
        assert parts_u4["counts"] == {"in_progress": 0, "in_review": 0, "archive": 0}

        # Submit valid report -> moves from "in_progress" to "in_review"
        sub_resp = client.post(
            "/api/tasks/1/submit",
            data={
                "resident_id": "1",
                "report_text": "Убрал центральную аллею парка имени Горького и собрал два мешка веток и листвы.",
            },
        )
        assert sub_resp.status_code == 201
        sub_id = sub_resp.json()["submission"]["id"]

        parts_review = client.get("/api/participations", params={"resident_id": 1}).json()
        assert parts_review["counts"]["in_progress"] == 0
        assert parts_review["counts"]["in_review"] == 1
        assert parts_review["in_review"][0]["effective_status"] == "pending_organizer"

        # Organizer returns for revision -> returns to "in_progress" with status "needs_revision"
        client.patch(
            f"/api/submissions/{sub_id}/review",
            json={"decision": "needs_revision", "comment": "Уточните участок аллеи рядом с входом."},
        )
        parts_rev = client.get("/api/participations", params={"resident_id": 1}).json()
        assert parts_rev["counts"]["in_progress"] == 1
        assert parts_rev["in_progress"][0]["effective_status"] == "needs_revision"
        assert parts_rev["in_progress"][0]["can_submit"] is True

        # Resident fixes report & organizer approves -> moves to "archive" with +25 points
        sub_resp2 = client.post(
            "/api/tasks/1/submit",
            data={
                "resident_id": "1",
                "report_text": "Убрал участок центральной аллеи парка имени Горького у главного входа со стороны Ершова.",
            },
        )
        sub_id2 = sub_resp2.json()["submission"]["id"]
        client.patch(
            f"/api/submissions/{sub_id2}/review",
            json={"decision": "approved", "comment": "Отлично, принято!"},
        )
        parts_arch = client.get("/api/participations", params={"resident_id": 1}).json()
        assert parts_arch["counts"]["archive"] == 1
        assert parts_arch["archive"][0]["effective_status"] == "approved"
        assert parts_arch["archive"][0]["points_awarded"] == 25


def test_deadline_rules_submitted_stays_in_review_and_unsubmitted_expires(manual_park_task):
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        manual_park_task()

        # Resident 1 starts task 1 and submits on time; Resident 4 starts task 1 and does NOT submit
        client.post("/api/tasks/1/start", json={"resident_id": 1})
        client.post("/api/tasks/1/start", json={"resident_id": 4})

        sub = client.post(
            "/api/tasks/1/submit",
            data={
                "resident_id": "1",
                "report_text": "Выполнил уборку в парке имени Горького вовремя, собрал весь мусор вдоль дорожки.",
            },
        )
        assert sub.status_code == 201

        # Simulate deadline passing for task 1
        db = SessionLocal()
        try:
            task = db.query(Task).filter(Task.id == 1).first()
            task.report_deadline_at = "2026-12-01T10:00+03:00"
            task.deadline = "2026-12-01"
            db.commit()
        finally:
            db.close()

        # Resident 1: report submitted on time MUST remain "in_review"
        p1 = client.get("/api/participations", params={"resident_id": 1}).json()
        assert p1["counts"]["in_review"] == 1
        assert p1["in_review"][0]["effective_status"] == "pending_organizer"

        # Resident 4: no report submitted -> moves to "archive" as "expired" & cannot submit
        p4 = client.get("/api/participations", params={"resident_id": 4}).json()
        assert p4["counts"]["archive"] == 1
        assert p4["archive"][0]["effective_status"] == "expired"
        assert p4["archive"][0]["can_submit"] is False

        late_submit = client.post(
            "/api/tasks/1/submit",
            data={"resident_id": "4", "report_text": "Попытался отправить отчёт уже после окончания срока."},
        )
        assert late_submit.status_code == 400
        assert "Приём отчётов завершён" in late_submit.json()["detail"]


def test_in_progress_sorted_by_nearest_deadline():
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        # Task 4 deadline: 2026-12-30, Task 1 deadline: 2026-12-20, Task 2 deadline: 2026-12-25
        client.post("/api/tasks/4/start", json={"resident_id": 1})
        client.post("/api/tasks/2/start", json={"resident_id": 1})
        client.post("/api/tasks/1/start", json={"resident_id": 1})

        p = client.get("/api/participations", params={"resident_id": 1}).json()
        ordered_ids = [item["task_id"] for item in p["in_progress"]]
        assert ordered_ids == [1, 2, 4]


def test_demo_residents_have_distinct_balances():
    with TestClient(app) as client:
        client.post("/api/demo/reset")

        residents = [user for user in client.get("/api/users").json() if user["role"] == "resident"]

        assert {resident["name"] for resident in residents} == {
            "Айрат Сафин",
            "Динара Валиева",
            "Мария Кузнецова",
            "Рустам Гарифуллин",
        }
        balances = [resident["points_balance"] for resident in residents]
        assert len(balances) == len(set(balances))


def test_seed_corrects_saved_riverfront_points_without_resetting_tasks():
    with TestClient(app) as client:
        assert client.post("/api/demo/reset").status_code == 200
        route = next(
            task for task in client.get("/api/tasks", params={"role": "resident"}).json()
            if task["title"] == "Найдите места, где велодорожка внезапно обрывается"
        )
        corrected = route["coordinates"]
        assert [(point["lat"], point["lng"]) for point in corrected] == [
            (55.802235, 49.109383), (55.804134, 49.146145),
        ]
        old_points = [
            {**corrected[0], "lat": 55.8015, "lng": 49.1088},
            {**corrected[1], "lat": 55.8037, "lng": 49.1407},
        ]
        selected_by_user = {**old_points[1], "label": "Пользовательская точка"}
        with SessionLocal() as db:
            db.get(Task, route["id"]).coordinates_json = json.dumps([*old_points, selected_by_user])
            db.commit()

    with TestClient(app) as client:
        task = client.get(f"/api/tasks/{route['id']}", params={"resident_id": 1}).json()["task"]
        assert task["title"] == route["title"]
        assert task["coordinates"] == [*corrected, selected_by_user]

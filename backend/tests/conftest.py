import json

import pytest


@pytest.fixture(autouse=True)
def use_demo_address_directory(monkeypatch):
    monkeypatch.setenv("ADDRESS_DIRECTORY_MODE", "demo")


@pytest.fixture
def manual_park_task():
    def configure():
        from app.database import SessionLocal
        from app.models import Task

        with SessionLocal() as db:
            task = db.get(Task, 1)
            task.verification_mode = "manual"
            db.commit()

    return configure


@pytest.fixture
def park_poll_answers():
    def answers(client):
        response = client.get("/api/tasks/2")
        assert response.status_code == 200
        questions = response.json()["task"]["poll_questions"]
        return json.dumps({question["id"]: question["options"][0] for question in questions})

    return answers

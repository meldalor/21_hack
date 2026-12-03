import pytest


@pytest.fixture(autouse=True)
def use_demo_address_directory(monkeypatch):
    monkeypatch.setenv("ADDRESS_DIRECTORY_MODE", "demo")

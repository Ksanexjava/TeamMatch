"""Мероприятия из data/events.json заливаются в живую базу без дублей и без удалений."""

import asyncio
import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from db.models import Event
from db.session import Session, init_db
from tools import import_events as tool
from webapp.main import app


def run(coro):
    return asyncio.run(coro)


def test_events_file_is_valid_and_every_published_event_has_a_cover():
    items = tool.load()
    assert len(items) >= 20
    for item in items:
        if item.get("is_published", True):
            assert item.get("cover"), item["title"]
            assert (tool.COVERS_DIR / item["cover"]).stat().st_size < 400_000, item["cover"]


def test_load_reports_problems(tmp_path: Path):
    bad = [
        {"title": "x" * 201, "cover": "nope.jpg"},
        {"title": "Хакатон", "starts_on": "весна 2027", "url": "https://a.example.org/"},
        {"title": "хакатон", "url": "http://www.a.example.org"},
    ]
    path = tmp_path / "events.json"
    path.write_text(json.dumps(bad, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(ValueError) as exc:
        tool.load(path)
    text = str(exc.value)
    assert "длиннее 200" in text and "nope.jpg" in text and "ГГГГ-ММ-ДД" in text
    assert "ссылка повторяется" in text and "название повторяется" in text


async def _events(*titles: str) -> dict[str, Event]:
    async with Session() as session:
        rows = (await session.execute(select(Event).where(Event.title.in_(titles)))).scalars().all()
    return {ev.title: ev for ev in rows}


def test_import_creates_updates_and_hides_without_deleting():
    items = [
        {"title": "Импорт: новый хакатон", "url": "https://new.example.org/hack", "format": "онлайн",
         "deadline_on": "2027-01-31", "about": "Описание", "cover": "veha.jpg"},
        {"title": "Импорт: кейс-чемпионат", "url": "https://old.example.org/case/", "city": "Новосибирск",
         "cover": "kograf.jpg"},
        {"title": "Импорт: скрытое", "url": "https://hidden.example.org", "cover": "becoder.jpg", "is_published": False},
    ]

    async def scenario():
        await init_db(seed=False)
        async with Session() as session:
            # То же мероприятие, заведённое раньше руками: другое название, ссылка с www и без слэша,
            # обложка скачана с сайта.
            session.add(Event(title="Кейс-чемп (старое имя)", url="https://www.old.example.org/case", cover="web:old.png"))
            session.add(Event(title="Импорт: чужое", url="https://other.example.org"))
            await session.commit()

        preview = await tool.import_events(items)
        assert preview["created"] == ["Импорт: новый хакатон", "Импорт: скрытое"]
        assert [t for t, _ in preview["updated"]] == ["Импорт: кейс-чемпионат"]
        assert {"название", "город", "обложка"} <= set(preview["updated"][0][1])
        assert "Импорт: чужое" in preview["others"] and preview["hidden"] == []
        assert "Импорт: новый хакатон" not in await _events("Импорт: новый хакатон")  # отчёт базу не трогает

        done = await tool.import_events(items, apply=True, hide_others=True)
        assert done["created"] == preview["created"] and done["old_covers"] == ["web:old.png"]
        assert "Импорт: чужое" in done["hidden"]

        rows = await _events("Импорт: новый хакатон", "Импорт: кейс-чемпионат", "Импорт: скрытое", "Импорт: чужое")
        assert rows["Импорт: новый хакатон"].cover == "static:veha.jpg"
        assert rows["Импорт: новый хакатон"].to_dict()["cover_url"] == "/static/events/veha.jpg"
        assert rows["Импорт: новый хакатон"].deadline_on.isoformat() == "2027-01-31"
        assert rows["Импорт: кейс-чемпионат"].city == "Новосибирск"
        assert rows["Импорт: кейс-чемпионат"].cover == "static:kograf.jpg"
        assert rows["Импорт: скрытое"].is_published is False
        assert rows["Импорт: чужое"].is_published is False  # снято с публикации, но не удалено

        again = await tool.import_events(items, apply=True)
        assert again["created"] == [] and again["updated"] == []
        assert len(again["unchanged"]) == 3

        # Возвращаем общую базу как была: остальные тесты рассчитывают на свои мероприятия.
        async with Session() as session:
            for ev in (await session.execute(select(Event))).scalars().all():
                if ev.title.startswith("Импорт: "):
                    await session.delete(ev)
                elif ev.title in done["hidden"]:
                    ev.is_published = True
            await session.commit()

    run(scenario())


def test_static_cover_is_served():
    with TestClient(app) as client:
        r = client.get("/static/events/veha.jpg")
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"

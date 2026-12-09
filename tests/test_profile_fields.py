"""Новые поля анкеты: город из справочника, своя роль, сайт, контакт и фото из мессенджера,
обложки мероприятий и добавление колонок в старую базу."""

import asyncio
import dataclasses

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text

from core import cities
from db.session import _add_new_columns
from webapp import fetch, main
from webapp.main import app
from webapp.profiles import normalize_website, validate_profile

BASE = {
    "name": "Саша",
    "city": "Новосибирск",
    "university": "НГУ",
    "degree": "бакалавриат",
    "course": 2,
    "direction": "Дизайн",
    "role": "дизайн",
    "looking_for": "хакатон",
    "interests": ["figma"],
    "username": "+7 900 123-45-67",
    "consent": True,
}

PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 64


def auth(raw):
    return {"Authorization": f"dev {raw}", "X-Platform": "web"}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


# ---------------------------------------------------------------- справочник городов

def test_city_must_come_from_the_list():
    assert cities.canonical("новосибирск") == "Новосибирск"
    assert cities.canonical(" г. Санкт петербург ") == "Санкт-Петербург"
    assert cities.canonical("спб") == "Санкт-Петербург"
    assert cities.canonical("Ростов на Дону") == "Ростов-на-Дону"
    assert cities.canonical("Кольцово") == "Кольцово"
    assert cities.canonical("Готэм") is None
    assert cities.suggest("Новосиб")[0] == "Новосибирск"
    assert "Новосибирск" in cities.suggest("Навосибирск")
    assert cities.all_cities()[0] == "Москва"

    clean, errors = validate_profile({**BASE, "city": "екатеринбург"})
    assert not errors and clean["city"] == "Екатеринбург"
    _, errors = validate_profile({**BASE, "city": "Мой посёлок"})
    assert errors["city"] == "Выбери город из списка"


def test_city_list_endpoint(client):
    r = client.get("/api/cities")
    assert r.status_code == 200
    items = r.json()["items"]
    assert len(items) > 1000 and items[:2] == ["Москва", "Санкт-Петербург"]


# ---------------------------------------------------------------- роль и сайт

def test_own_role_in_other():
    assert validate_profile({**BASE, "role": "ml"})[0]["role"] == "ML"
    clean, errors = validate_profile({**BASE, "role": "  Продакт   менеджер "})
    assert not errors and clean["role"] == "Продакт менеджер"
    assert "role" in validate_profile({**BASE, "role": ""})[1]
    assert "role" in validate_profile({**BASE, "role": "x" * 41})[1]
    assert "role" in validate_profile({**BASE, "role": "реклама t.me/chan"})[1]


def test_website_is_normalized():
    assert normalize_website("example.com/me") == "https://example.com/me"
    assert normalize_website("HTTP://Portfolio.Dev") == "http://portfolio.dev"
    assert normalize_website("сайт.рф") == "https://сайт.рф"
    for bad in ("javascript:alert(1)", "http://user:pass@evil.com", "localhost", "просто текст", "ftp://x.ru", "1.2.3.4"):
        assert normalize_website(bad) is None, bad
    clean, errors = validate_profile({**BASE, "website": "behance.net/sasha"})
    assert not errors and clean["website"] == "https://behance.net/sasha"
    assert "website" in validate_profile({**BASE, "website": "не ссылка"})[1]


# ---------------------------------------------------------------- контакт из мессенджера

def test_contact_comes_from_messenger_username(client):
    me = client.get("/api/me", headers=auth("tg:77101:sasha_nsk")).json()
    assert me["user"]["contact"] == "@sasha_nsk"
    # Что бы ни прислала форма, контакт — ник аккаунта.
    r = client.put("/api/profile", json=BASE, headers=auth("tg:77101:sasha_nsk"))
    assert r.status_code == 200, r.text
    assert r.json()["contact"] == "@sasha_nsk"
    # Сменил ник в Telegram — контакт обновился при следующем открытии.
    me = client.get("/api/me", headers=auth("tg:77101:sasha_new")).json()
    assert me["profile"]["contact"] == "@sasha_new"


def test_without_username_contact_is_typed_by_hand(client):
    h = auth("tg:77102:")
    assert client.get("/api/me", headers=h).json()["user"]["contact"] == ""
    r = client.put("/api/profile", json={**BASE, "username": ""}, headers=h)
    assert r.status_code == 422 and "username" in r.json()["errors"]
    r = client.put("/api/profile", json=BASE, headers=h)
    assert r.status_code == 200 and r.json()["contact"] == "+7 900 123-45-67"
    # Телефон, введённый руками, ник из мессенджера молча не заменяет.
    me = client.get("/api/me", headers=auth("tg:77102:got_nick")).json()
    assert me["profile"]["contact"] == "+7 900 123-45-67"


def test_linked_account_keeps_contact_of_main_account(client):
    tg = auth("tg:77103:main_nick")
    client.put("/api/profile", json=BASE, headers=tg)
    code = client.post("/api/link/code", headers=tg).json()["code"]
    mx = auth("max:77203:other_nick")
    assert client.post("/api/link", json={"code": code}, headers=mx).json() == {"ok": True}
    me = client.get("/api/me", headers=mx).json()
    assert me["user"]["contact"] == "" and me["profile"]["contact"] == "@main_nick"


def test_same_username_in_both_messengers_is_a_duplicate(client):
    client.put("/api/profile", json=BASE, headers=auth("tg:77104:twin"))
    r = client.put("/api/profile", json=BASE, headers=auth("max:77204:twin"))
    assert r.status_code == 409 and r.json()["contact"] == "@twin"


# ---------------------------------------------------------------- фото из мессенджера

def test_messenger_photo_missing(client):
    r = client.get("/api/messenger-photo", headers=auth("anna"))
    assert r.status_code == 404 and "Загрузи своё" in r.json()["detail"]


def test_messenger_photo_from_init_data(client, monkeypatch):
    async def fake_current_user():
        user = main.dev_user("max:77301:pic")
        return dataclasses.replace(user, profile_id=user.user_id, photo_url="https://i.example.org/a.jpg")

    async def fake_download(url, check_public=True):
        assert url == "https://i.example.org/a.jpg"
        return PNG, "png"

    monkeypatch.setattr(fetch, "download_image", fake_download)
    app.dependency_overrides[main.current_user] = fake_current_user
    try:
        r = client.get("/api/messenger-photo")
    finally:
        app.dependency_overrides.clear()
    assert r.status_code == 200 and r.headers["content-type"] == "image/png" and r.content == PNG


# ---------------------------------------------------------------- обложки мероприятий

@pytest.fixture()
def admin(monkeypatch):
    monkeypatch.setattr(main, "settings", dataclasses.replace(main.settings, admin_token="secret"))
    return {"X-Admin-Token": "secret"}


def test_event_cover_upload_site_and_delete(client, admin, monkeypatch):
    ev = client.post("/api/admin/events", json={"title": "Хакатон", "url": "https://hack.example.org"}, headers=admin).json()
    r = client.post(f"/api/admin/events/{ev['id']}/cover", files={"file": ("c.png", PNG, "image/png")}, headers=admin)
    assert r.status_code == 200 and r.json()["cover_url"].startswith("/media/")
    first = r.json()["cover_url"]
    assert client.get(first).status_code == 200

    async def fake_preview(url):
        assert url == "https://hack.example.org"
        return "https://cdn.example.org/og.png"

    async def fake_download(url, check_public=True):
        return PNG, "png"

    monkeypatch.setattr(fetch, "preview_image_url", fake_preview)
    monkeypatch.setattr(fetch, "download_image", fake_download)
    r = client.post(f"/api/admin/events/{ev['id']}/cover/from-site", headers=admin)
    assert r.status_code == 200 and r.json()["cover_url"] != first
    assert client.get(first).status_code == 404  # старая обложка удалена с диска

    listed = {e["id"]: e for e in client.get("/api/events", headers=auth("anna")).json()["items"]}
    assert listed[ev["id"]]["cover_url"] == r.json()["cover_url"]

    r = client.delete(f"/api/admin/events/{ev['id']}/cover", headers=admin)
    assert r.json()["cover_url"] == ""
    assert client.delete(f"/api/admin/events/{ev['id']}", headers=admin).json() == {"ok": True}


def test_missing_covers_are_filled_from_sites(client, admin, monkeypatch):
    with_site = client.post("/api/admin/events", json={"title": "Со ссылкой", "url": "https://a.example.org"}, headers=admin).json()
    broken = client.post("/api/admin/events", json={"title": "Сайт без картинки", "url": "https://b.example.org"}, headers=admin).json()
    no_site = client.post("/api/admin/events", json={"title": "Без ссылки"}, headers=admin).json()
    asked = []

    async def fake_preview(url):
        asked.append(url)
        if "b.example" in url:
            raise fetch.FetchError("На странице нет картинки-превью")
        return "https://cdn.example.org/og.png"

    async def fake_download(url, check_public=True):
        return PNG, "png"

    monkeypatch.setattr(fetch, "preview_image_url", fake_preview)
    monkeypatch.setattr(fetch, "download_image", fake_download)
    assert asyncio.run(main.fill_missing_covers()) >= 1  # в общей базе могут быть мероприятия других тестов
    covers = {e["id"]: e["cover_url"] for e in client.get("/api/admin/events", headers=admin).json()["items"]}
    assert covers[with_site["id"]].startswith("/media/")
    assert covers[broken["id"]] == "" and covers[no_site["id"]] == ""
    # Второй проход не трогает тех, у кого обложка уже есть.
    asked.clear()
    asyncio.run(main.fill_missing_covers())
    assert "https://a.example.org" not in asked
    for ev in (with_site, broken, no_site):
        client.delete(f"/api/admin/events/{ev['id']}", headers=admin)


def test_cover_from_site_needs_url(client, admin):
    ev = client.post("/api/admin/events", json={"title": "Без сайта"}, headers=admin).json()
    r = client.post(f"/api/admin/events/{ev['id']}/cover/from-site", headers=admin)
    assert r.status_code == 422


def test_preview_image_is_read_from_meta(monkeypatch):
    html = b'<html><head><meta property="og:image" content="/img/cover.png"></head></html>'

    async def fake_get(url, max_bytes, check_public=True):
        return html, "text/html; charset=utf-8"

    monkeypatch.setattr(fetch, "get_bytes", fake_get)
    assert asyncio.run(fetch.preview_image_url("https://ev.example.org/page")) == "https://ev.example.org/img/cover.png"


def test_internal_addresses_are_refused():
    for url in ("http://127.0.0.1/x.png", "http://10.0.0.5/", "http://[::1]/", "file:///etc/passwd"):
        with pytest.raises(fetch.FetchError):
            asyncio.run(fetch._check_public(url))


# ---------------------------------------------------------------- старая база получает новые колонки

def test_new_columns_are_added_to_old_tables(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE profiles (user_id VARCHAR(64) PRIMARY KEY, name VARCHAR(100))"))
        conn.execute(text("CREATE TABLE events (id INTEGER PRIMARY KEY, title VARCHAR(200))"))
        conn.execute(text("INSERT INTO profiles VALUES ('u1', 'Old')"))
    with engine.begin() as conn:
        _add_new_columns(conn)
        _add_new_columns(conn)  # повторный запуск ничего не ломает
    columns = {c["name"] for c in inspect(engine).get_columns("profiles")}
    assert "website" in columns
    assert "cover" in {c["name"] for c in inspect(engine).get_columns("events")}
    with engine.connect() as conn:
        assert conn.execute(text("SELECT website FROM profiles")).scalar() == ""


# ---------------------------------------------------------------- новая редакция документов

def test_reconsent_after_documents_change(client, monkeypatch):
    h = auth("tg:77401:docs")
    client.put("/api/profile", json=BASE, headers=h)
    assert client.get("/api/me", headers=h).json()["consent_outdated"] is False
    # Вышла новая редакция — приложение просит подтвердить, после подтверждения не просит.
    newer = dataclasses.replace(main.settings, consent_version="2099-01-01")
    monkeypatch.setattr("db.repo.settings", newer)
    assert client.get("/api/me", headers=h).json()["consent_outdated"] is True
    assert client.post("/api/consent", headers=h).json() == {"ok": True}
    assert client.get("/api/me", headers=h).json()["consent_outdated"] is False


def test_city_with_any_dash():
    assert cities.canonical("Ростов—на—Дону") == "Ростов-на-Дону"
    assert cities.canonical("ростов – на – дону") == "Ростов-на-Дону"

# tools/import_events.py
#
# Заливает мероприятия из data/events.json в работающую базу. Новые добавляет, уже заведённые
# (та же ссылка или то же название) обновляет и ставит им обложки из webapp/static/events.
# Ничего не удаляет. Мероприятия, которых нет в файле, по желанию снимает с публикации —
# вернуть их можно галочкой в редакторе /admin.
#
# На сервере, в папке ~/TeamMatch, после git pull и пересборки:
#   docker compose exec webapp python -m tools.import_events                      — показать, что изменится
#   docker compose exec webapp python -m tools.import_events --yes                — применить
#   docker compose exec webapp python -m tools.import_events --yes --hide-others  — и снять с публикации
#                                                                                   всё, чего нет в файле
#
# Запускать в контейнере webapp: у него подключена папка media, и прежние обложки,
# скачанные с сайтов, удалятся вместе с заменой.

import argparse
import asyncio
import contextlib
import json
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

from sqlalchemy import select

from config import settings
from db.models import Event
from db.session import EVENTS_PATH, Session, engine

COVERS_DIR = Path(__file__).resolve().parent.parent / "webapp" / "static" / "events"

TEXT_FIELDS = ("title", "organizer", "url", "city", "format", "team_size", "about")
DATE_FIELDS = ("starts_on", "deadline_on")
LIMITS = {"title": 200, "organizer": 120, "url": 500, "city": 100, "format": 40, "team_size": 20}
FIELD_NAMES = {
    "title": "название", "organizer": "организатор", "url": "ссылка", "city": "город",
    "format": "формат", "team_size": "команда", "starts_on": "старт", "deadline_on": "дедлайн",
    "about": "описание", "cover": "обложка", "is_published": "публикация",
}


def url_key(url: str | None) -> str:
    """Ссылка без схемы, www, хвостового слэша и параметров: так одна страница узнаётся всегда."""
    parts = urlsplit((url or "").strip().lower())
    host = parts.netloc.removeprefix("www.")
    return host + parts.path.rstrip("/") if host else ""


def title_key(title: str | None) -> str:
    return " ".join((title or "").casefold().replace("ё", "е").split())


def load(path: Path = EVENTS_PATH) -> list[dict]:
    """Мероприятия из файла. Если что-то не влезет в базу или нет обложки — ValueError со списком."""
    items = json.loads(path.read_text(encoding="utf-8"))
    problems = []
    seen_urls, seen_titles = set(), set()
    for number, item in enumerate(items, 1):
        name = item.get("title") or f"№{number}"
        if not str(item.get("title") or "").strip():
            problems.append(f"{name}: нет названия")
        for field, limit in LIMITS.items():
            if len(str(item.get(field) or "")) > limit:
                problems.append(f"{name}: поле {field} длиннее {limit} символов")
        for field in DATE_FIELDS:
            if item.get(field):
                try:
                    date.fromisoformat(item[field])
                except ValueError:
                    problems.append(f"{name}: {field} не в формате ГГГГ-ММ-ДД")
        cover = item.get("cover")
        if cover and (Path(cover).name != cover or not (COVERS_DIR / cover).is_file()):
            problems.append(f"{name}: нет файла обложки webapp/static/events/{cover}")
        key = url_key(item.get("url"))
        if key and key in seen_urls:
            problems.append(f"{name}: ссылка повторяется")
        if title_key(name) in seen_titles:
            problems.append(f"{name}: название повторяется")
        seen_urls.add(key)
        seen_titles.add(title_key(name))
    if problems:
        raise ValueError("\n".join(problems))
    return items


def _values(item: dict) -> dict:
    out = {field: str(item.get(field) or "").strip() for field in TEXT_FIELDS}
    for field in DATE_FIELDS:
        out[field] = date.fromisoformat(item[field]) if item.get(field) else None
    if item.get("cover"):
        out["cover"] = f"static:{item['cover']}"
    out["is_published"] = bool(item.get("is_published", True))
    return out


async def import_events(items: list[dict], apply: bool = False, hide_others: bool = False) -> dict:
    """Сверяет файл с базой. apply=False — только отчёт, база не меняется."""
    report = {"created": [], "updated": [], "unchanged": [], "others": [], "hidden": [], "old_covers": []}
    async with Session() as session:
        existing = (await session.execute(select(Event).order_by(Event.id))).scalars().all()
        by_url = {url_key(ev.url): ev for ev in existing if url_key(ev.url)}
        by_title = {title_key(ev.title): ev for ev in existing}
        matched: set[int] = set()
        for item in items:
            values = _values(item)
            ev = by_url.get(url_key(values["url"])) or by_title.get(title_key(values["title"]))
            if ev is None or ev.id in matched:
                report["created"].append(values["title"])
                if apply:
                    session.add(Event(**values))
                continue
            matched.add(ev.id)
            changes = [field for field, value in values.items() if getattr(ev, field) != value]
            if not changes:
                report["unchanged"].append(values["title"])
                continue
            report["updated"].append((values["title"], [FIELD_NAMES[f] for f in changes]))
            if "cover" in changes and (ev.cover or "").startswith("web:"):
                report["old_covers"].append(ev.cover)
            if apply:
                for field in changes:
                    setattr(ev, field, values[field])
        for ev in existing:
            if ev.id in matched or not ev.is_published:
                continue
            report["others"].append(ev.title)
            if hide_others:
                report["hidden"].append(ev.title)
                if apply:
                    ev.is_published = False
        if apply:
            await session.commit()
    if apply:
        media = Path(settings.media_dir).resolve()
        for cover in report["old_covers"]:
            with contextlib.suppress(OSError):
                (media / Path(cover[4:]).name).unlink()
    return report


def _print(report: dict, apply: bool, hide_others: bool) -> None:
    if report["created"]:
        print(f"{'Добавлено' if apply else 'Будет добавлено'}: {len(report['created'])}")
        for title in report["created"]:
            print(f"  + {title}")
    if report["updated"]:
        print(f"{'Обновлено' if apply else 'Будет обновлено'}: {len(report['updated'])}")
        for title, fields in report["updated"]:
            print(f"  ~ {title} ({', '.join(fields)})")
    if report["unchanged"]:
        print(f"Уже как в файле: {len(report['unchanged'])}")
    if report["hidden"]:
        print(f"{'Снято с публикации' if apply else 'Будет снято с публикации'}: {len(report['hidden'])}")
        for title in report["hidden"]:
            print(f"  - {title}")
    elif report["others"]:
        print(f"Опубликованы, но нет в файле: {len(report['others'])}")
        for title in report["others"]:
            print(f"  · {title}")
        print("Чтобы скрыть их из ленты, добавьте --hide-others (ничего не удаляется).")
    if not apply:
        flags = "--yes --hide-others" if hide_others else "--yes"
        print(f"Чтобы применить, запустите ещё раз с {flags}.")


async def _run(apply: bool, hide_others: bool) -> dict:
    try:
        return await import_events(load(), apply=apply, hide_others=hide_others)
    finally:
        await engine.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Залить мероприятия из data/events.json в базу.")
    parser.add_argument("--yes", action="store_true", help="применить; без флага только показать")
    parser.add_argument("--hide-others", action="store_true", help="снять с публикации мероприятия, которых нет в файле")
    args = parser.parse_args(argv)
    try:
        report = asyncio.run(_run(apply=args.yes, hide_others=args.hide_others))
    except ValueError as exc:
        print(f"В data/events.json ошибки, ничего не меняю:\n{exc}")
        return 1
    _print(report, apply=args.yes, hide_others=args.hide_others)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

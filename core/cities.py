"""Справочник городов России: в анкете город выбирают из списка, а не пишут как попало.

Источник: «1117 Russian cities with city name, region, geographic coordinates and 2020
population estimate», E. Pogrebnyak, Zenodo, https://doi.org/10.5281/zenodo.5151423,
лицензия CC BY 4.0 (данные Росстата). В data/cities.json — уникальные названия,
по убыванию численности населения: так крупные города первыми выпадают в подсказках.
"""

import difflib
import json
import re
from functools import lru_cache
from pathlib import Path

CITIES_PATH = Path(__file__).resolve().parent.parent / "data" / "cities.json"

# Не города по статусу, но там живут и учатся наши пользователи.
EXTRA = ["Кольцово"]


@lru_cache(maxsize=1)
def all_cities() -> list[str]:
    names = json.loads(CITIES_PATH.read_text(encoding="utf-8"))
    return names + [n for n in EXTRA if n not in names]


def _key(text: str) -> str:
    """«г. Санкт петербург» → «санкт-петербург»: регистр, ё, пробелы и дефисы не важны."""
    value = (text or "").strip().lower().replace("ё", "е")
    value = re.sub(r"^(г\.|г |город )\s*", "", value)
    value = re.sub(r"[\s\-\u2010\u2013\u2014]+", "-", value)
    return value.strip("-. ")


@lru_cache(maxsize=1)
def _index() -> dict[str, str]:
    return {_key(name): name for name in all_cities()}


ALIASES = {"спб": "Санкт-Петербург", "питер": "Санкт-Петербург", "мск": "Москва", "нск": "Новосибирск"}


def canonical(text: str) -> str | None:
    """Название из справочника или None, если такого города нет."""
    key = _key(text)
    if not key:
        return None
    return _index().get(key) or ALIASES.get(key)


def suggest(text: str, limit: int = 3) -> list[str]:
    """Похожие названия для подсказки «может, вы имели в виду…»."""
    key = _key(text)
    if not key:
        return []
    index = _index()
    starts = [name for k, name in index.items() if k.startswith(key)]
    if starts:
        return starts[:limit]
    close = difflib.get_close_matches(key, list(index), n=limit, cutoff=0.75)
    return [index[k] for k in close]

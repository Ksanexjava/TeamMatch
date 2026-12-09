"""Картинки извне: фото профиля из мессенджера и обложки мероприятий с сайтов организаторов.

Сервер ходит только по адресам, которые пришли из подписанной initData мессенджера
или которые админ указал в редакторе мероприятий. Даже так проверяем каждый шаг:
только http(s), только публичные адреса (не внутренняя сеть сервера), ограничение
размера и времени, и картинка должна быть JPG, PNG или WEBP по сигнатуре, а не по заголовку.
"""

import asyncio
import ipaddress
import re
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

import httpx

from config import settings
from messengers import telegram

MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_PAGE_BYTES = 2 * 1024 * 1024
TIMEOUT = 10
MAX_REDIRECTS = 3
USER_AGENT = "Mozilla/5.0 (compatible; MateBot/1.0)"


class FetchError(Exception):
    """Текст исключения можно показывать человеку: в нём нет адресов и токенов."""


def image_ext(head: bytes) -> str | None:
    if head.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    return None


async def _check_public(url: str) -> None:
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise FetchError("Нужна ссылка, которая начинается с http:// или https://")
    port = parts.port or (443 if parts.scheme == "https" else 80)
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(parts.hostname, port)
    except OSError as exc:
        raise FetchError("Сайт не найден") from exc
    for info in infos:
        if not ipaddress.ip_address(info[4][0]).is_global:
            raise FetchError("Ссылка ведёт во внутреннюю сеть")


async def get_bytes(url: str, max_bytes: int, *, check_public: bool = True) -> tuple[bytes, str]:
    """Скачать до max_bytes. Перенаправления проходим сами, проверяя каждый адрес."""
    async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False,
                                 headers={"User-Agent": USER_AGENT}) as client:
        for _ in range(MAX_REDIRECTS + 1):
            if check_public:
                await _check_public(url)
            try:
                async with client.stream("GET", url) as response:
                    if response.is_redirect and response.headers.get("location"):
                        url = urljoin(url, response.headers["location"])
                        continue
                    if response.status_code != 200:
                        raise FetchError(f"Сайт ответил ошибкой {response.status_code}")
                    buf = bytearray()
                    async for chunk in response.aiter_bytes():
                        buf += chunk
                        if len(buf) > max_bytes:
                            raise FetchError("Файл слишком большой")
                    return bytes(buf), response.headers.get("content-type", "")
            except httpx.HTTPError as exc:
                raise FetchError("Не удалось скачать: сайт не ответил") from exc
    raise FetchError("Слишком много перенаправлений")


async def download_image(url: str, *, check_public: bool = True) -> tuple[bytes, str]:
    data, _ = await get_bytes(url, MAX_IMAGE_BYTES, check_public=check_public)
    ext = image_ext(data[:16])
    if ext is None:
        raise FetchError("По ссылке не картинка JPG, PNG или WEBP")
    return data, ext


class _PreviewImage(HTMLParser):
    KEYS = ("og:image:secure_url", "og:image", "twitter:image", "twitter:image:src")

    def __init__(self) -> None:
        super().__init__()
        self.found: dict[str, str] = {}

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "meta":
            key = (a.get("property") or a.get("name") or "").lower()
            if key in self.KEYS and a.get("content") and key not in self.found:
                self.found[key] = a["content"].strip()
        elif tag == "link" and a.get("rel", "").lower() == "image_src" and a.get("href"):
            self.found.setdefault("image_src", a["href"].strip())


async def preview_image_url(page_url: str) -> str:
    """Адрес картинки-превью страницы (og:image), которую сайт сам отдаёт для ссылок."""
    html, content_type = await get_bytes(page_url, MAX_PAGE_BYTES)
    match = re.search(r"charset=([\w-]+)", content_type, re.IGNORECASE)
    try:
        text = html.decode(match.group(1) if match else "utf-8", errors="replace")
    except LookupError:
        text = html.decode("utf-8", errors="replace")
    parser = _PreviewImage()
    parser.feed(text)
    for key in (*_PreviewImage.KEYS, "image_src"):
        if parser.found.get(key):
            return urljoin(page_url, parser.found[key])
    raise FetchError("На странице нет картинки-превью – загрузите обложку файлом")


async def telegram_avatar(chat_id: int) -> tuple[bytes, str] | None:
    """Текущее фото профиля через Bot API (работает и через ретранслятор TELEGRAM_API_BASE).

    Пусто, если фото нет или человек скрыл его настройками приватности.
    """
    if not telegram.enabled():
        return None
    photos = await telegram.call("getUserProfilePhotos", {"user_id": chat_id, "limit": 1})
    sizes = (photos or {}).get("photos") or []
    if not sizes or not sizes[0]:
        return None
    fitting = [s for s in sizes[0] if s.get("width", 0) <= 800] or sizes[0]
    best = max(fitting, key=lambda s: s.get("width", 0))
    info = await telegram.call("getFile", {"file_id": best["file_id"]})
    path = (info or {}).get("file_path")
    if not path:
        return None
    base = settings.telegram_api_base or telegram.TELEGRAM_API
    # Адрес с токеном бота: проверка «публичный ли адрес» не нужна, но и в логи он не попадает.
    return await download_image(f"{base}/file/bot{settings.telegram_bot_token}/{path}", check_public=False)

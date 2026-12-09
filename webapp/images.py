"""Убираем из картинок метаданные: EXIF (в нём бывают координаты съёмки), XMP, текстовые поля.

Фото анкеты раздаётся всем, кто видит карточку, а в EXIF снимков с телефона часто лежат GPS,
модель телефона и время съёмки. Мини-приложение и так пересобирает фото на устройстве
(без метаданных), а здесь – страховка для всего, что пришло другим путём.

Пикселей не трогаем – только вырезаем служебные блоки, поэтому обходимся без Pillow.
У JPEG сохраняем один тег – поворот (Orientation), иначе снимок «на боку» лёг бы набок.
"""

from __future__ import annotations

import struct
from pathlib import Path

# JPEG: APP1 – EXIF и XMP, APP13 – IPTC (Photoshop), COM – комментарий.
_JPEG_DROP = {0xE1, 0xED, 0xFE}
# PNG: EXIF и текстовые чанки (в них пишут автора, программу, координаты).
_PNG_DROP = {b"eXIf", b"tEXt", b"zTXt", b"iTXt", b"tIME"}
# WEBP: EXIF и XMP.
_WEBP_DROP = {b"EXIF", b"XMP "}


def strip_metadata(data: bytes, ext: str) -> bytes:
    """Та же картинка без метаданных. Если формат не разобрался – возвращаем как было."""
    try:
        if ext == "jpg":
            return _strip_jpeg(data)
        if ext == "png":
            return _strip_png(data)
        if ext == "webp":
            return _strip_webp(data)
    except (IndexError, ValueError, struct.error):
        pass
    return data


def _exif_orientation(payload: bytes) -> int:
    """Значение тега Orientation из блока APP1 «Exif\\0\\0…», 1 – если его нет."""
    if not payload.startswith(b"Exif\0\0"):
        return 1
    tiff = payload[6:]
    order = {b"II": "<", b"MM": ">"}.get(tiff[:2])
    if order is None:
        return 1
    (ifd,) = struct.unpack(order + "I", tiff[4:8])
    (count,) = struct.unpack(order + "H", tiff[ifd:ifd + 2])
    for i in range(count):
        entry = tiff[ifd + 2 + 12 * i: ifd + 14 + 12 * i]
        tag, kind = struct.unpack(order + "HH", entry[:4])
        if tag == 0x0112 and kind == 3:
            (value,) = struct.unpack(order + "H", entry[8:10])
            return value if 1 <= value <= 8 else 1
    return 1


def _orientation_app1(value: int) -> bytes:
    """Минимальный EXIF: один тег Orientation и больше ничего."""
    tiff = b"MM\0*" + struct.pack(">I", 8) + struct.pack(">H", 1)
    tiff += struct.pack(">HHIHH", 0x0112, 3, 1, value, 0) + struct.pack(">I", 0)
    payload = b"Exif\0\0" + tiff
    return b"\xff\xe1" + struct.pack(">H", len(payload) + 2) + payload


def _strip_jpeg(data: bytes) -> bytes:
    if data[:2] != b"\xff\xd8":
        raise ValueError("не JPEG")
    out = [b"\xff\xd8"]
    orientation = 1
    pos = 2
    while pos < len(data):
        if data[pos] != 0xFF:
            raise ValueError("сбилась разметка JPEG")
        marker = data[pos + 1]
        if marker == 0xFF:  # заполнитель между блоками
            pos += 1
            continue
        if marker == 0xDA or marker == 0xD9:  # дальше – сами пиксели, их не трогаем
            out.append(data[pos:])
            break
        if 0xD0 <= marker <= 0xD7 or marker == 0x01:  # блоки без длины
            out.append(data[pos:pos + 2])
            pos += 2
            continue
        (length,) = struct.unpack(">H", data[pos + 2:pos + 4])
        end = pos + 2 + length
        if end > len(data):
            raise ValueError("обрезанный JPEG")
        if marker in _JPEG_DROP:
            if marker == 0xE1 and orientation == 1:
                orientation = _exif_orientation(data[pos + 4:end])
        else:
            out.append(data[pos:end])
        pos = end
    else:
        raise ValueError("нет данных изображения")
    if orientation != 1:
        out.insert(1, _orientation_app1(orientation))
    return b"".join(out)


def _strip_png(data: bytes) -> bytes:
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("не PNG")
    out = [data[:8]]
    pos = 8
    while pos < len(data):
        (length,) = struct.unpack(">I", data[pos:pos + 4])
        kind = data[pos + 4:pos + 8]
        end = pos + 12 + length
        if end > len(data):
            raise ValueError("обрезанный PNG")
        if kind not in _PNG_DROP:
            out.append(data[pos:end])
        pos = end
        if kind == b"IEND":
            break
    return b"".join(out)


def _strip_webp(data: bytes) -> bytes:
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise ValueError("не WEBP")
    chunks = []
    pos = 12
    while pos + 8 <= len(data):
        kind = data[pos:pos + 4]
        (size,) = struct.unpack("<I", data[pos + 4:pos + 8])
        end = pos + 8 + size + (size & 1)
        if pos + 8 + size > len(data):
            raise ValueError("обрезанный WEBP")
        body = data[pos + 8:pos + 8 + size]
        if kind == b"VP8X" and body:
            body = bytes([body[0] & ~0x0C]) + body[1:]  # снять флаги «есть EXIF» и «есть XMP»
        if kind not in _WEBP_DROP:
            chunks.append(kind + struct.pack("<I", size) + body + (b"\0" if size & 1 else b""))
        pos = end
    if pos < len(data) or not chunks:
        raise ValueError("непонятный хвост WEBP")
    payload = b"WEBP" + b"".join(chunks)
    return b"RIFF" + struct.pack("<I", len(payload)) + payload


def scrub_dir(folder: Path) -> int:
    """Пройтись по уже сохранённым картинкам и убрать метаданные. Сколько файлов поменялось."""
    changed = 0
    for path in folder.glob("*"):
        ext = path.suffix.lstrip(".").lower()
        if ext not in ("jpg", "png", "webp") or not path.is_file():
            continue
        try:
            data = path.read_bytes()
            clean = strip_metadata(data, ext)
            if clean != data:
                tmp = path.with_suffix(path.suffix + ".tmp")
                tmp.write_bytes(clean)
                tmp.replace(path)
                changed += 1
        except OSError:
            continue
    return changed

"""Из фото убираются метаданные: EXIF с координатами съёмки, XMP, текстовые поля."""

import struct

from fastapi.testclient import TestClient

from webapp import images
from webapp.main import app

SECRET = b"GPS-55.0302N-82.9204E"


def segment(marker: int, payload: bytes) -> bytes:
    return bytes([0xFF, marker]) + struct.pack(">H", len(payload) + 2) + payload


def exif(orientation: int, order: str = "<") -> bytes:
    """EXIF с поворотом и «координатами» (как пишет камера телефона)."""
    mark = b"II" if order == "<" else b"MM"
    ifd = struct.pack(order + "H", 2)
    ifd += struct.pack(order + "HHIHH", 0x0112, 3, 1, orientation, 0)
    ifd += struct.pack(order + "HHII", 0x8825, 4, 1, 38)  # указатель на GPS-блок
    ifd += struct.pack(order + "I", 0)
    tiff = mark + struct.pack(order + "HI", 42, 8) + ifd + SECRET
    return b"Exif\0\0" + tiff


def jpeg(*segments: bytes) -> bytes:
    pixels = segment(0xDA, b"\x01\x01\x00\x00\x3f\x00") + b"\x12\x34\xff\x00\x56" + b"\xff\xd9"
    return b"\xff\xd8" + segment(0xE0, b"JFIF\0\x01\x01\0\0\x01\0\x01\0\0") + b"".join(segments) \
        + segment(0xDB, b"\0" + bytes(64)) + pixels


def test_jpeg_loses_exif_but_keeps_rotation():
    for order in ("<", ">"):
        raw = jpeg(segment(0xE1, exif(6, order)), segment(0xE1, b"http://ns.adobe.com/xap/1.0/\0" + SECRET),
                   segment(0xFE, b"comment " + SECRET))
        clean = images.strip_metadata(raw, "jpg")
        assert SECRET not in clean
        assert clean.endswith(b"\x12\x34\xff\x00\x56\xff\xd9")  # пиксели не тронуты
        app1 = clean.index(b"\xff\xe1")
        assert images._exif_orientation(clean[app1 + 4:]) == 6


def test_jpeg_without_rotation_gets_no_exif():
    clean = images.strip_metadata(jpeg(segment(0xE1, exif(1))), "jpg")
    assert b"\xff\xe1" not in clean and b"Exif" not in clean
    assert images.strip_metadata(clean, "jpg") == clean  # повторно ничего не меняется


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + b"\0\0\0\0"


def test_png_text_and_exif_chunks_dropped():
    raw = b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", bytes(13)) + png_chunk(b"tEXt", b"Author\0" + SECRET) \
        + png_chunk(b"eXIf", exif(1)[6:]) + png_chunk(b"IDAT", b"pixels") + png_chunk(b"IEND", b"")
    clean = images.strip_metadata(raw, "png")
    assert SECRET not in clean and b"IDAT" in clean and clean.endswith(png_chunk(b"IEND", b""))


def test_webp_exif_dropped_and_flags_cleared():
    vp8x = bytes([0x08 | 0x04 | 0x10]) + bytes(9)
    body = b"WEBP" + b"VP8X" + struct.pack("<I", 10) + vp8x + b"VP8 " + struct.pack("<I", 4) + b"data" \
        + b"EXIF" + struct.pack("<I", len(SECRET)) + SECRET + (b"\0" if len(SECRET) & 1 else b"")
    raw = b"RIFF" + struct.pack("<I", len(body)) + body
    clean = images.strip_metadata(raw, "webp")
    assert SECRET not in clean and b"VP8 " in clean
    assert struct.unpack("<I", clean[4:8])[0] == len(clean) - 8
    assert clean[20] == 0x10  # остался только флаг альфа-канала


def test_broken_files_are_left_as_is():
    for data, ext in ((b"\xff\xd8\xff\xe1\x00", "jpg"), (b"\x89PNG\r\n\x1a\n" + bytes(64), "png"), (b"RIFF\0\0\0\0WEBPxx", "webp")):
        assert images.strip_metadata(data, ext) == data


def test_uploaded_photo_is_served_without_gps(tmp_path):
    with TestClient(app) as client:
        h = {"Authorization": "dev exifer", "X-Platform": "web"}
        client.put("/api/profile", json={
            "name": "Гео", "city": "Новосибирск", "university": "НГУ", "degree": "бакалавриат", "course": 1,
            "direction": "ИТ", "role": "дизайн", "looking_for": "хакатон", "interests": ["figma"],
            "username": "@geo", "consent": True,
        }, headers=h)
        r = client.post("/api/profile/photo", files={"file": ("p.jpg", jpeg(segment(0xE1, exif(3))), "image/jpeg")}, headers=h)
        assert r.status_code == 200
        served = client.get(r.json()["photo_url"])
        assert SECRET not in served.content
        assert served.headers["cache-control"].startswith("private")

    (tmp_path / "old.jpg").write_bytes(jpeg(segment(0xE1, exif(1))))
    (tmp_path / "note.txt").write_bytes(SECRET)
    assert images.scrub_dir(tmp_path) == 1
    assert SECRET not in (tmp_path / "old.jpg").read_bytes()

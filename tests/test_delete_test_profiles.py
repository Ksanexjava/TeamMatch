"""Перед пилотом тестовые анкеты убираются из базы целиком, живые люди остаются."""

import asyncio

from sqlalchemy import func, select

from db import repo
from db.models import Profile, ProfileEvent, Swipe, UserSettings
from db.session import Session, init_db, seed_test_profiles

REAL = {
    "name": "Лёша",
    "city": "Новосибирск",
    "university": "НГУ",
    "course": 2,
    "role": "разработка",
    "looking_for": "хакатон",
    "interests": ["python"],
    "username": "@cleanup_real",
}


def run(coro):
    return asyncio.run(coro)


async def _count(model, *where) -> int:
    async with Session() as session:
        return await session.scalar(select(func.count()).select_from(model).where(*where))


def test_delete_test_profiles_keeps_real_people():
    async def scenario():
        await init_db()
        assert await _count(Profile, Profile.is_test.is_(True)) == 40

        await repo.save_profile("cleanup:1", REAL)
        await repo.save_profile("cleanup:2", {**REAL, "username": "@cleanup_real2"})
        await repo.save_swipe("cleanup:1", "u001", liked=True, message="привет")
        await repo.save_swipe("u001", "cleanup:1", liked=True)  # мэтч живого человека с тестовой анкетой
        await repo.save_swipe("cleanup:2", "u002", liked=False)
        await repo.save_swipe("cleanup:1", "cleanup:2", liked=True)
        await repo.set_search_mode("u003", "event")
        async with Session() as session:
            session.add(ProfileEvent(profile_id="u004", event_id=None))
            await session.commit()

        preview = await repo.delete_test_profiles(dry_run=True)
        assert preview == {"profiles": 40, "swipes": 3, "people": 2}
        assert await _count(Profile, Profile.is_test.is_(True)) == 40  # dry run ничего не трогает

        done = await repo.delete_test_profiles()
        assert done == preview
        assert await _count(Profile, Profile.is_test.is_(True)) == 0
        assert await repo.get_profile("cleanup:1") is not None
        assert await repo.get_profile("cleanup:2") is not None
        # Остался только свайп между живыми людьми.
        assert await _count(Swipe, Swipe.from_id.like("cleanup:%"), Swipe.to_id.like("cleanup:%")) == 1
        assert await _count(Swipe, Swipe.to_id.like("u0%")) == 0
        assert await _count(Swipe, Swipe.from_id.like("u0%")) == 0
        assert await _count(UserSettings, UserSettings.user_id == "u003") == 0
        assert await _count(ProfileEvent, ProfileEvent.profile_id == "u004") == 0

        assert await repo.delete_test_profiles() == {"profiles": 0, "swipes": 0, "people": 0}

        # Возвращаем базу как была: остальные тесты рассчитывают на тестовые анкеты.
        await repo.delete_profile("cleanup:1")
        await repo.delete_profile("cleanup:2")
        await seed_test_profiles()
        assert await _count(Profile, Profile.is_test.is_(True)) == 40

    run(scenario())


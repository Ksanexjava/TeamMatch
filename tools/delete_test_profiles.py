# tools/delete_test_profiles.py
#
# Убирает из базы тестовые анкеты (is_test) вместе с их лайками, мэтчами и настройками.
# Нужен перед пилотом с живыми людьми. Удаление не отменить.
#
# На сервере, в папке ~/TeamMatch:
#   docker compose exec bot python -m tools.delete_test_profiles         — только посчитать
#   docker compose exec bot python -m tools.delete_test_profiles --yes   — удалить
#
# Чтобы анкеты не вернулись при следующем запуске, в .env должно быть SEED_TEST_PROFILES=0.

import argparse
import asyncio

from config import settings
from db.repo import delete_test_profiles
from db.session import engine


def _describe(stats: dict) -> str:
    return (
        f"тестовых анкет: {stats['profiles']}, "
        f"свайпов с ними: {stats['swipes']}, "
        f"живых людей, чьи лайки и мэтчи с ними уйдут: {stats['people']}"
    )


async def _run(apply: bool) -> dict:
    try:
        return await delete_test_profiles(dry_run=not apply)
    finally:
        await engine.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Удалить тестовые анкеты (is_test) из базы.")
    parser.add_argument("--yes", action="store_true", help="удалить; без флага только посчитать")
    args = parser.parse_args(argv)

    stats = asyncio.run(_run(apply=args.yes))
    if not stats["profiles"]:
        print("Тестовых анкет в базе нет.")
    elif args.yes:
        print("Удалено — " + _describe(stats))
    else:
        print("Будет удалено — " + _describe(stats))
        print("Чтобы удалить, запустите ещё раз с --yes.")

    if settings.seed_test_profiles:
        print(
            "Внимание: SEED_TEST_PROFILES=1, при следующем запуске бот снова загрузит тестовые анкеты. "
            "Поставьте в .env SEED_TEST_PROFILES=0 и перезапустите: docker compose up -d"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Exercise Compose interpolation with disposable settings and no running services."""

import tempfile
import unittest
from pathlib import Path

from validate import inspect, isolated, plan


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.base = Path(directory.name)

    def services(self, stage):
        directory = self.base / stage
        directory.mkdir()
        suffix = stage + ".invalid"
        stack = directory / "stack.env"
        stack.write_text(
            f"STAGE={stage}\nREVISION={'a' * 40}\nCONFIG_DIR={directory}\n"
            f"API_HOST=api.{suffix}\nWEB_HOST=web.{suffix}\n"
            f"WEB_PORT=3000\nAPI_PORT=8000\nBB_SUPPORT_EMAIL=help@{suffix}\n"
        )
        (directory / "backend.env").write_text(
            f"DJANGO_SECRET_KEY={stage}-$literal\nPOSTGRES_PASSWORD={stage}-password\n"
            f"POSTGRES_HOST=db.{suffix}\nPOSTGRES_DB=orders\nPOSTGRES_USER=backend\n"
            f"CATALOG_MEDIA_ORIGIN=https://media.{suffix}\nEMAIL_HOST_USER=mail@{suffix}\n"
            f"EMAIL_HOST_PASSWORD={stage}-smtp\nDEFAULT_FROM_EMAIL=help@{suffix}\n"
            f"BB_MONITOR_RECEIVER=https://alerts.{suffix}/receive\n"
        )
        return plan(stage, stack)

    def test_separation(self):
        staging = inspect("staging", self.services("staging"))
        production = inspect("production", self.services("production"))
        isolated(staging, production)
        self.assertEqual(
            staging[1]["DJANGO_SECRET_KEY"].replace("$$", "$"), "staging-$literal"
        )
        production[1]["POSTGRES_HOST"] = staging[1]["POSTGRES_HOST"]
        with self.assertRaisesRegex(ValueError, "shared POSTGRES_HOST"):
            isolated(staging, production)

    def test_fail_closed(self):
        services = self.services("staging")
        with self.assertRaisesRegex(ValueError, "stage"):
            inspect("production", services)
        self.assertNotIn("DJANGO_SECRET_KEY", services["web"]["environment"])
        services["mail"]["environment"]["POSTGRES_HOST"] = "unexpected"
        with self.assertRaisesRegex(ValueError, "mail"):
            inspect("staging", services)

    def test_worker(self):
        import subprocess
        from unittest.mock import patch

        import worker

        with (
            patch("sys.stderr"),
            patch.object(worker, "HEARTBEAT", self.base / "ok"),
            patch.object(worker.time, "sleep", side_effect=StopIteration),
            patch.object(worker.subprocess, "run") as command,
        ):
            with self.assertRaises(StopIteration):
                worker.run("expire_orders")
            self.assertTrue(worker.HEARTBEAT.exists())
            command.side_effect = subprocess.TimeoutExpired("manage.py", 120)
            with self.assertRaises(StopIteration):
                worker.run("expire_orders")
            self.assertFalse(worker.HEARTBEAT.exists())

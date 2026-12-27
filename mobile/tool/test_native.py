import argparse
import io
import plistlib
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import build_candidate
import verify_native


class NativeReleaseTests(unittest.TestCase):
    def test_release_requires_https_api_hostname(self):
        for origin in (
            "",
            "http://api.example.org",
            "https://localhost",
            "https://127.0.0.1",
            "https://api.example.org/path",
            "https://api.example.org:0",
            "https://name@api.example.org",
            "https://api.example.org?test",
        ):
            with (
                self.subTest(origin=origin),
                self.assertRaises(argparse.ArgumentTypeError),
            ):
                build_candidate.https_origin(origin)

    def test_missing_or_invalid_public_contact_blocks_signed_build(self):
        args = [
            "build_candidate",
            "driver",
            "appbundle",
            "--origin",
            "https://api.example.org",
            "--build",
            "2",
        ]
        for value in ("", "help@example.org?subject=hi", "help@example.org%0A"):
            with (
                patch.object(sys, "argv", args),
                patch.dict("os.environ", {"BB_SUPPORT_EMAIL": value}),
                patch("sys.stderr", io.StringIO()),
                patch("subprocess.run") as build,
                self.assertRaises(SystemExit),
            ):
                build_candidate.main()
            build.assert_not_called()

    @patch.dict("os.environ", {"BB_SUPPORT_EMAIL": "help@example.org"})
    def test_signed_build_uses_matching_target_and_api_origins(self):
        origin = "https://staging.example.org:8443"
        for role, target in (
            ("driver", "lib/main_driver.dart"),
            ("customer", "lib/main.dart"),
        ):
            for artifact in ("appbundle", "ipa"):
                args = [
                    "build_candidate",
                    role,
                    artifact,
                    "--origin",
                    origin,
                    "--build",
                    "5",
                ]
                with patch.object(sys, "argv", args), patch("subprocess.run") as build:
                    build_candidate.main()
                build.assert_called_once_with(
                    [
                        "flutter",
                        "build",
                        artifact,
                        "--release",
                        "--flavor",
                        role,
                        "-t",
                        target,
                        "--build-number=5",
                        f"--dart-define=ACCOUNT_API_BASE_URL={origin}",
                        f"--dart-define=CATALOG_API_BASE_URL={origin}",
                        "--dart-define=BB_SUPPORT_EMAIL=help@example.org",
                    ],
                    check=True,
                )

    def test_android_artifact_labels(self):
        manifest = b"""<manifest xmlns:android="http://schemas.android.com/apk/res/android"
            package="com.bloombite.bloombite.driver">
            <application android:label="BloomBite Driver"/></manifest>"""
        with (
            patch("subprocess.check_output", return_value=manifest),
            patch("shutil.which", return_value="apkanalyzer"),
        ):
            for file in ("app.apk", "app.aab"):
                self.assertEqual(
                    verify_native.android_identity(Path(file)),
                    verify_native.IDENTITIES["driver"],
                )

    def test_ios_archive_and_mismatched_role(self):
        with tempfile.TemporaryDirectory() as tmp:
            ipa = Path(tmp) / "Runner.ipa"
            info = plistlib.dumps(
                {
                    "CFBundleIdentifier": "com.bloombite.bloombite",
                    "CFBundleDisplayName": "BloomBite",
                },
                fmt=plistlib.FMT_BINARY,
            )
            with zipfile.ZipFile(ipa, "w") as archive:
                archive.writestr("Payload/Runner.app/Info.plist", info)
            self.assertEqual(
                verify_native.ios_identity(ipa), verify_native.IDENTITIES["customer"]
            )
            with (
                patch.object(sys, "argv", ["verify_native", "driver", str(ipa)]),
                patch("sys.stderr", io.StringIO()),
                self.assertRaises(SystemExit) as error,
            ):
                verify_native.main()
            self.assertEqual(error.exception.code, 2)

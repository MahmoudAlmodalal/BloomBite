"""Build one signed mobile artifact with a single HTTPS API origin."""

import argparse
import os
import re
import subprocess
from urllib.parse import urlsplit

TARGETS = {"customer": "lib/main.dart", "driver": "lib/main_driver.dart"}


def https_origin(value):
    try:
        url = urlsplit(value)
        host = url.hostname
        if (
            url.scheme == "https"
            and host
            and re.fullmatch(r"[a-zA-Z0-9.-]+(?::[0-9]+)?", url.netloc)
            and url.port != 0
            and all(
                re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", part)
                for part in host.split(".")
            )
            and host != "localhost"
            and not host.endswith(".localhost")
            and not re.fullmatch(r"[.0-9]+", host)
            and value == f"https://{url.netloc}"
        ):
            return value
    except ValueError:
        pass
    raise argparse.ArgumentTypeError("Specify an HTTPS API hostname without a path")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=TARGETS)
    parser.add_argument("artifact", choices=("appbundle", "ipa"))
    parser.add_argument("--origin", type=https_origin, required=True)
    parser.add_argument("--build", type=int, required=True)
    args = parser.parse_args()
    if args.build < 1:
        parser.error("Build number must be positive")
    email = os.environ.get("BB_SUPPORT_EMAIL", "").strip()
    if len(email) > 254 or not re.fullmatch(
        r"[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9-]+\.)+[a-z]{2,63}",
        email,
        re.IGNORECASE | re.ASCII,
    ):
        parser.error("Set BB_SUPPORT_EMAIL to a valid public mailbox")
    subprocess.run(
        [
            "flutter",
            "build",
            args.artifact,
            "--release",
            "--flavor",
            args.role,
            "-t",
            TARGETS[args.role],
            f"--build-number={args.build}",
            f"--dart-define=ACCOUNT_API_BASE_URL={args.origin}",
            f"--dart-define=CATALOG_API_BASE_URL={args.origin}",
            f"--dart-define=BB_SUPPORT_EMAIL={email}",
        ],
        check=True,
    )


if __name__ == "__main__":
    main()

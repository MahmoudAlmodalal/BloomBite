"""Validate the actual Compose plan without printing secrets or starting services."""

import argparse
import json
import os
import re
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent


def require(condition, name):
    if not condition:
        raise ValueError(name)


def plan(stage, path):
    # Never let inherited shell variables replace the chosen environment's values.
    data = subprocess.check_output(
        [
            "docker",
            "compose",
            "--env-file",
            str(path.resolve()),
            "-p",
            "bloombite-" + stage,
            "-f",
            str(HERE / "compose.yaml"),
            "config",
            "--format",
            "json",
        ],
        env={key: os.environ[key] for key in ("PATH", "HOME") if key in os.environ},
        stderr=subprocess.DEVNULL,
    )
    return json.loads(data)["services"]


def inspect(stage, services):
    api = services["api"]["environment"]
    web = services["web"]["environment"]
    require(stage in {"staging", "production"} and api["DJANGO_ENV"] == stage, "stage")
    require(
        re.fullmatch(r"bloombite-api:[a-f0-9]{40}", services["api"]["image"]),
        "revision",
    )
    require(
        services["web"]["image"].split(":")[-1]
        == services["api"]["image"].split(":")[-1],
        "web revision",
    )
    for name in ("mail", "expiry", "inbox", "monitor"):
        require(
            services[name]["environment"] == api
            and services[name]["image"] == services["api"]["image"],
            name,
        )
    origin = "https://" + api["DJANGO_ALLOWED_HOSTS"]
    require(
        origin == web["IDENTITY_API_BASE_URL"] == web["CATALOG_API_BASE_URL"],
        "API routing",
    )
    hosts = set()
    for value in (origin, api["WEB_ORIGINS"], api["CATALOG_MEDIA_ORIGIN"]):
        parsed = urlsplit(value)
        host = parsed.hostname or ""
        require(
            value == f"https://{host}"
            and "." in host
            and not host.endswith((".test", ".localhost", ".example", ".example.org"))
            and re.fullmatch(r"[a-z0-9.-]+", host),
            "service DNS",
        )
        hosts.add(host)
    require(len(hosts) == 3, "separate web, API and media origins")
    require(
        re.fullmatch(
            r"[a-zA-Z0-9_+.-]+@[a-zA-Z0-9.-]+[.][a-zA-Z]{2,63}", web["BB_SUPPORT_EMAIL"]
        ),
        "public support email",
    )
    for key in (
        "POSTGRES_DB",
        "POSTGRES_HOST",
        "POSTGRES_USER",
        "POSTGRES_PASSWORD",
        "DJANGO_SECRET_KEY",
        "EMAIL_HOST_USER",
        "EMAIL_HOST_PASSWORD",
        "DEFAULT_FROM_EMAIL",
        "BB_MONITOR_RECEIVER",
    ):
        require(api.get(key, "").strip(), key)
    require(
        all(
            port["host_ip"] == "127.0.0.1"
            for svc in services.values()
            for port in svc.get("ports", [])
        ),
        "loopback binding",
    )
    if stage == "staging":
        require(
            not api.get("PUBLIC_ROLLOUT_APPROVAL"), "public rollout outside production"
        )
    return hosts, api


def isolated(staging, production):
    stage_hosts, stage = staging
    prod_hosts, prod = production
    require(not stage_hosts.intersection(prod_hosts), "shared service host")
    for key in (
        "POSTGRES_HOST",
        "POSTGRES_PASSWORD",
        "DJANGO_SECRET_KEY",
        "EMAIL_HOST_USER",
        "EMAIL_HOST_PASSWORD",
        "BB_MONITOR_RECEIVER",
    ):
        require(stage[key] != prod[key], f"shared {key}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=["staging", "production"])
    parser.add_argument("file", type=Path)
    parser.add_argument(
        "--compare",
        type=Path,
        help="Opposite environment, only on an authorized configuration host",
    )
    args = parser.parse_args()
    try:
        selected = inspect(args.stage, plan(args.stage, args.file))
        if args.compare:
            other = "staging" if args.stage == "production" else "production"
            isolated(selected, inspect(other, plan(other, args.compare)))
    except (KeyError, ValueError, subprocess.CalledProcessError) as exc:
        parser.error(
            "Review deployment settings. "
            + (str(exc) if type(exc) is ValueError else "Plan unavailable.")
        )
    print(
        "Compose checks passed. Verify actual isolation and run the container preflight."
    )

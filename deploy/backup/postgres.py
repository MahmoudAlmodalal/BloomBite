"""Capture a PG16 snapshot or verify it exclusively in a new, isolated container."""

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

# Aggregate within currencies. Keep operational numbers inside protected backup storage.
GROUPS = {
    "orders_order": (
        "currency, order_status, payment_status, delivery_status",
        "sum(total)",
    ),
    "orders_paymentattempt": ("currency, status, provider_status", "sum(amount)"),
    "orders_paymentevent": ("needs_review", ""),
    "finance_ledgerentry": (
        "currency, kind",
        "sum(cash), sum(processor), sum(restaurant), sum(platform), sum(driver_amount)",
    ),
    "finance_settlementbatch": ("currency, status", "sum(total_amount)"),
    "finance_payout": ("batch_id", "sum(amount)"),
    "finance_payoutcheck": ("payout_id", "sum(amount)"),
    "notifications_notificationevent": ("status", ""),
    "push_pushdelivery": ("status", ""),
    "django_migrations": ("app", ""),
}
CHECKS = [
    f"SELECT coalesce(json_agg(g), '[]') FROM (SELECT {fields}, count(*)"
    + (f", {amounts}" if amounts else "")
    + f" FROM public.{table} GROUP BY {fields} ORDER BY {fields}) AS g;"
    for table, (fields, amounts) in GROUPS.items()
]
SQL = "\n".join(CHECKS) + "\n"
PSQL = ["psql", "-X", "-qAt", "-w", "-v", "ON_ERROR_STOP=1"]


def execute(*args, **kw):
    return subprocess.run(
        args, check=True, stderr=subprocess.DEVNULL, stdout=subprocess.PIPE, **kw
    ).stdout


def source_env():
    env = {k: v for k, v in os.environ.items() if not k.startswith("PG")}
    for name in (
        "PGHOST",
        "PGPORT",
        "PGUSER",
        "PGDATABASE",
        "PGPASSFILE",
        "PGSSLROOTCERT",
    ):
        if not os.environ.get(name):
            raise ValueError(f"Set {name}")
        env[name] = os.environ[name]
    if env["PGHOST"].startswith("/") or "," in env["PGHOST"]:
        raise ValueError("Specify one TLS host")
    for name in ("PGPASSFILE", "PGSSLROOTCERT"):
        path = Path(env[name])
        if not path.is_absolute() or not path.is_file():
            raise ValueError("Supply absolute paths to credential files")
    if Path(env["PGPASSFILE"]).stat().st_mode & 0o077:
        raise ValueError("PGPASSFILE must be private")
    return dict(
        env, PGSSLMODE="verify-full", PGGSSENCMODE="disable", PGCONNECT_TIMEOUT="10"
    )


def capture(folder, prefix, env):
    for tool in ("pg_dump", "psql"):
        if b"PostgreSQL) 16." not in execute(*prefix, tool, "--version", env=env):
            raise ValueError("Use PostgreSQL 16 clients")
    folder.mkdir(mode=0o700)
    dump = folder / "database.dump"
    # Keep the exporting transaction alive until pg_dump finishes importing its snapshot.
    with subprocess.Popen(
        [*prefix, *PSQL],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        env=env,
        text=True,
    ) as session:
        try:
            session.stdin.write(
                "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n"
                "SELECT current_setting('server_version_num'), pg_export_snapshot();\n"
                + SQL
            )
            session.stdin.flush()
            version, snapshot = session.stdout.readline().strip().split("|")
            if int(version) // 10000 != 16 or not re.fullmatch("[0-9A-F-]+", snapshot):
                raise ValueError("Expected a PostgreSQL 16 snapshot")
            checks = [session.stdout.readline().strip() for _ in CHECKS]
            if not all(checks):
                raise ValueError("Missing source checks")
            with dump.open("xb") as stream:
                subprocess.run(
                    [*prefix, "pg_dump", "-w", "-Fc", "--snapshot", snapshot],
                    stdin=subprocess.DEVNULL,
                    stdout=stream,
                    stderr=subprocess.DEVNULL,
                    check=True,
                    env=env,
                )
                os.fsync(stream.fileno())
        finally:
            session.stdin.close()
        if session.wait():
            raise ValueError("Snapshot session failed")
    with dump.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    with (folder / "manifest.json").open("x") as stream:
        json.dump(
            {
                "completed": datetime.now(UTC).isoformat(),
                "sha256": digest,
                "checks": checks,
            },
            stream,
        )
        stream.flush()
        os.fsync(stream.fileno())


@contextmanager
def isolated():
    container = (
        execute(
            "docker",
            "run",
            "-d",
            "--rm",
            "--network=none",
            "--log-driver=none",
            "--tmpfs",
            "/var/lib/postgresql/data",
            "-e",
            "POSTGRES_HOST_AUTH_METHOD=trust",
            "-e",
            "PGUSER=postgres",
            "postgres:16",
        )
        .decode()
        .strip()
    )
    if not re.fullmatch("[a-f0-9]{64}", container):
        raise ValueError("Expected a disposable Docker container")
    try:
        prefix = ["docker", "exec", "-i", container]
        for _ in range(60):
            try:
                execute(
                    *prefix, "pg_isready", "-h", "127.0.0.1", stdin=subprocess.DEVNULL
                )
            except subprocess.CalledProcessError:
                time.sleep(1)
                continue
            yield prefix
            return
        raise ValueError("Isolated database did not start")
    finally:
        execute("docker", "rm", "-f", container)


def verify(folder):
    manifest = json.loads((folder / "manifest.json").read_bytes())
    with (folder / "database.dump").open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != manifest["sha256"]:
            raise ValueError("Archive checksum mismatch")
        stream.seek(0)
        with isolated() as prefix:
            execute(
                *prefix,
                "pg_restore",
                "--single-transaction",
                "--exit-on-error",
                "--no-owner",
                "--no-privileges",
                "-d",
                "postgres",
                stdin=stream,
            )
            restored = execute(*prefix, *PSQL, input=SQL.encode()).decode().splitlines()
            if restored != manifest["checks"]:
                raise ValueError("Restored totals differ")


def self_test():
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / "snapshot"
        with isolated() as prefix:
            for table, (fields, amounts) in GROUPS.items():
                columns = [f"{name} text" for name in fields.split(", ")]
                columns += [
                    f"{name} numeric" for name in re.findall(r"sum\((\w+)\)", amounts)
                ]
                values = ", ".join(["'1'"] * len(columns))
                sql = f"CREATE TABLE {table} ({', '.join(columns)}); INSERT INTO {table} VALUES ({values});"
                execute(*prefix, *PSQL, input=sql.encode())
            capture(folder, prefix, os.environ)
        verify(folder)
        with (folder / "database.dump").open("ab") as dump:
            dump.write(b"corruption")
        try:
            verify(folder)
        except ValueError as exc:
            if str(exc) == "Archive checksum mismatch":
                return
            raise
        raise ValueError("Damaged archive was accepted")


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("backup", "verify"):
        commands.add_parser(name).add_argument("folder", type=Path)
    commands.add_parser("self-test")
    args = parser.parse_args()
    start = time.monotonic()
    if args.command == "backup":
        capture(args.folder, [], source_env())
    elif args.command == "verify":
        verify(args.folder)
    else:
        self_test()
    print(f"{args.command} passed in {time.monotonic() - start:.1f}s")


if __name__ == "__main__":
    try:
        main()
    except (subprocess.CalledProcessError, OSError, KeyError, ValueError) as exc:
        print(
            f"Operation failed ({type(exc).__name__}). Check the operator guide.",
            file=sys.stderr,
        )
        sys.exit(1)

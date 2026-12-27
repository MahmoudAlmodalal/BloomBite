"""Run one non-overlapping periodic job per process, with a bounded runtime."""

import subprocess
import sys
import time
from pathlib import Path

INTERVALS = {
    "deliver_challenges": 5,
    "deliver_notifications": 5,
    "expire_orders": 10,
    "monitor_marketplace": 60,
}
HEARTBEAT = Path("/tmp/job-ok")


def run(job):
    interval = INTERVALS[job]
    while True:
        started = time.monotonic()
        try:
            subprocess.run(
                [sys.executable, "manage.py", job],
                check=True,
                timeout=120,
            )
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            HEARTBEAT.unlink(missing_ok=True)
            print(f"{job} failed", file=sys.stderr)
        else:
            HEARTBEAT.touch()
        time.sleep(max(1, interval - (time.monotonic() - started)))


if __name__ == "__main__":
    if sys.argv[1:] == ["--health"]:
        sys.exit(
            0
            if HEARTBEAT.exists() and time.time() - HEARTBEAT.stat().st_mtime < 125
            else 1
        )
    run(sys.argv[1])

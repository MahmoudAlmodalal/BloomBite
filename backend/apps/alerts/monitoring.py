"""Opt-in, local checkout metrics. Only opaque identifiers leave the request."""

import json
import logging
import math
import os
import re
import time
from uuid import uuid4

CHECKOUT_PATHS = {"/api/v1/account/quote", "/api/v1/account/quote/review", "/api/v1/account/orders"}
ORDER_REF = re.compile(r"BB-[0-9A-F]{8}")
LIMIT = 4 * 1024 * 1024
logger = logging.getLogger(__name__)


def append_sample(filename, record):
    # Serialize cooperating local workers during compaction. The file must be
    # provisioned by the operator, outside any served or backed-up media tree.
    import fcntl

    data = (json.dumps(record) + "\n").encode()
    with open(filename, "r+b") as events:
        fcntl.flock(events, fcntl.LOCK_EX)
        size = events.seek(0, os.SEEK_END)
        if size + len(data) > LIMIT:
            events.seek(-(LIMIT // 2), os.SEEK_END)
            events.readline()
            tail = events.read()
            events.seek(0)
            events.write(tail)
            events.truncate()
        events.write(data)


class CheckoutTelemetry:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        filename = os.environ.get("BB_CHECKOUT_TELEMETRY")
        if not filename or request.method != "POST" or request.path_info not in CHECKOUT_PATHS:
            return self.get_response(request)

        started = time.monotonic()
        response = self.get_response(request)
        record = {
            "at": int(time.time()),
            "ms": round((time.monotonic() - started) * 1000),
            "status": response.status_code,
            "id": uuid4().hex,
        }
        response["X-Request-ID"] = record["id"]
        try:
            if request.path_info == "/api/v1/account/orders" and response.status_code in (200, 201):
                reference = json.loads(response.content).get("reference")
                if isinstance(reference, str) and ORDER_REF.fullmatch(reference):
                    record["order"] = reference
            append_sample(filename, record)
        except (ImportError, OSError, ValueError, AttributeError):
            # Never turn an already persisted order into a failed checkout.
            logger.warning("Checkout telemetry unavailable")
        return response


def checkout_window(now):
    import fcntl

    failed = []
    durations = []
    with open(os.environ["BB_CHECKOUT_TELEMETRY"], "rb") as events:
        fcntl.flock(events, fcntl.LOCK_SH)
        lines = events.read(LIMIT).splitlines()
    for line in lines:
        event = json.loads(line)
        if not 0 <= now - event["at"] < 300:
            continue
        if not re.fullmatch("[0-9a-f]{32}", event["id"]) or type(event["ms"]) is not int:
            raise ValueError("Malformed checkout sample")
        durations.append(event["ms"])
        if event["status"] >= 500:
            failed.append(event["id"])
    p95 = sorted(durations)[math.ceil(0.95 * len(durations)) - 1] if durations else None
    return {
        "checkout_requests": len(durations),
        "checkout_failures": len(failed),
        "checkout_p95_ms": p95,
    }, failed[-5:]

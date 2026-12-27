"""Probe Gunicorn locally using the same canonical headers as the trusted TLS ingress."""

import json
import os
import sys
from http.client import HTTPConnection

connection = HTTPConnection("127.0.0.1", 8000, timeout=5)
connection.request(
    "GET",
    "/health/ready",
    headers={"Host": os.environ["DJANGO_ALLOWED_HOSTS"], "X-Forwarded-Proto": "https"},
)
response = connection.getresponse()
sys.exit(
    0
    if response.status == 200 and json.loads(response.read()).get("ready") is True
    else 1
)

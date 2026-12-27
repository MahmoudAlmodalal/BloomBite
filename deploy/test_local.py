"""End-to-end check for deploy/local.sh with synthetic email and no real providers."""

import json
import re
import secrets
import time
from http.cookiejar import CookieJar
from urllib.request import HTTPCookieProcessor, ProxyHandler, Request, build_opener

WEB = "http://127.0.0.1:3100"
MAIL = "http://127.0.0.1:8125/api/v1"
client = build_opener(ProxyHandler({}), HTTPCookieProcessor(CookieJar()))


def read(url):
    with client.open(url, timeout=20) as response:
        return response.read().decode()


def post(action, data):
    token = json.loads(read(WEB + "/api/v1/auth/csrf"))["csrfToken"]
    request = Request(
        WEB + "/api/v1/auth/" + action,
        data=json.dumps(data).encode(),
        headers={
            "Content-Type": "application/json",
            "X-CSRFToken": token,
            "Origin": WEB,
        },
    )
    with client.open(request, timeout=20) as response:
        return json.load(response)


def main():
    if "Samboro Ramen" not in read(WEB + "/en/restaurants/samboro-ramen"):
        raise RuntimeError("Seeded catalog missing")
    if "support@example.test" not in read(WEB + "/en/sign-in"):
        raise RuntimeError("Expected local support contact")
    email = secrets.token_hex(10) + "@example.test"
    data = {"email": email, "password": secrets.token_urlsafe(24)}
    post("register", data)
    for _ in range(45):
        inbox = json.loads(read(MAIL + "/messages"))
        for message in inbox["messages"]:
            if any(recipient["Address"] == email for recipient in message["To"]):
                body = json.loads(read(MAIL + "/message/" + message["ID"]))["Text"]
                code = re.search(r"\b[0-9]{6}\b", body)
                if not code or not post("verify", dict(data, code=code[0])).get("ok"):
                    raise RuntimeError("Could not confirm local registration")
                post("login", data)
                if json.loads(read(WEB + "/api/v1/auth/session"))["email"] != email:
                    raise RuntimeError("Session mismatch")
                print("Local catalog, email verification and customer session passed.")
                return
        time.sleep(1)
    raise RuntimeError("Local verification email timed out")


if __name__ == "__main__":
    main()

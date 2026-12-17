import io
import re

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client

from ..models.core import User

ACCOUNT = "/api/v1/account/"
PROFILE = ACCOUNT + "profile"
PHOTO = ACCOUNT + "photo"
PASSWORD = "Memorable-Customer-132!"
EMAIL = "profile@example.test"


def post(client, path, **data):
    return client.post(path, data, content_type="application/json")


def customer(email):
    person = User.objects.create_user(email, PASSWORD, is_verified=True)
    person.grants.create(role="customer")
    return person


def login(email=EMAIL, *, native=False):
    device = Client()
    path = "auth/native-login" if native else "auth/login"
    response = post(device, "/api/v1/" + path, email=email, password=PASSWORD)
    assert response.status_code == 200, response.content
    if native:
        return Client(HTTP_AUTHORIZATION="Bearer " + response.json()["token"])
    return device


@pytest.fixture
def web(db, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    customer(EMAIL)
    return login()


def photo():
    from PIL import Image

    image = io.BytesIO()
    Image.new("RGB", (5, 5), "orange").save(image, format="PNG")
    return SimpleUploadedFile("a.png", image.getvalue(), content_type="image/png")


def test_profile_and_private_photo_follow_customer_across_devices(web):
    details = {"name": "عمر", "phone": "+970 595 000 111"}
    saved = web.post(PROFILE, {**details, "photo": photo()})
    assert saved.status_code == 200
    assert saved.json()["has_photo"]
    native = login(native=True)
    assert native.get(PROFILE).json().items() >= details.items()
    response = native.get(PHOTO)
    assert response["Content-Type"] == "image/jpeg"
    assert response.content.startswith(b"\xff\xd8")
    assert "no-store" in response["Cache-Control"]
    assert Client().get(PHOTO).status_code == 401


def test_invalid_input_cannot_partially_change_profile(web):
    assert web.post(PROFILE, {"name": "Sam", "photo": photo()}).status_code == 200
    original = web.get(PHOTO).content
    for data in (
        {"name": " "},
        {"phone": "invalid"},
        {"email": "new@example.test"},
        {"language": "fr"},
        {"theme": "not-a-theme"},
        {"photo": "invalid"},
    ):
        assert post(web, PROFILE, **data).status_code == 400
    for content, mime in (
        (b"not an image", "image/jpeg"),
        (photo().read(), "image/jpeg"),
        (photo().read() + bytes(5 * 1024 * 1024), "image/png"),
    ):
        upload = SimpleUploadedFile("photo.jpg", content, content_type=mime)
        response = web.post(PROFILE, {"name": "Changed", "photo": upload})
        assert response.status_code == 400
        assert response.json()["error"] == "invalid_photo"
    assert web.get(PROFILE).json()["name"] == "Sam"
    assert web.get(PHOTO).content == original


def test_preferences_survive_relogin_and_stay_private(web):
    other = customer("other@example.test")
    assert web.post(PROFILE, {"photo": photo()}).status_code == 200
    for language in ("en", "ar"):
        for theme in ("dark", "light"):
            preferences = {"language": language, "theme": theme}
            assert post(web, PROFILE, **preferences).status_code == 200
            assert login(native=True).get(PROFILE).json().items() >= preferences.items()
    assert web.get(PROFILE, {"user_id": other.pk}).status_code == 400
    assert post(web, PROFILE, user_id=other.pk, theme="dark").status_code == 400
    second = login(other.email)
    assert second.get(PROFILE).json()["theme"] == "light"
    assert second.get(PHOTO).status_code == 404
    assert second.get(PHOTO, {"user_id": web.get(PROFILE).json()["id"]}).status_code == 404


def test_email_change_requires_reauth_and_session_bound_verification(
    web, mailoutbox, django_capture_on_commit_callbacks
):
    native = login(native=True)
    email = "new@example.test"
    path = ACCOUNT + "email"
    assert post(web, path, email=email, password="incorrect").status_code == 400
    assert not mailoutbox
    with django_capture_on_commit_callbacks(execute=True):
        assert post(web, path, email=email, password=PASSWORD).status_code == 200
    assert mailoutbox[0].to == [email]
    code = re.search(r"\b[0-9]{6}\b", mailoutbox[0].body).group()
    verify = path + "/verify"
    assert post(native, verify, email=email, code=code).status_code == 400
    assert web.get(PROFILE).json()["email"] == EMAIL
    assert post(web, verify, email=email, code=code).json()["email"] == email
    assert post(web, verify, email=email, code=code).status_code == 400
    assert native.get(PROFILE).status_code == 401
    assert login(email).get(PROFILE).json()["email"] == email


def test_closure_requires_reauthentication_then_blocks_all_devices_and_retries(web):
    native = login(native=True)
    other = customer("other@example.test")
    close = ACCOUNT + "close"
    assert web.get(close).status_code == 405
    assert post(web, close, password="wrong").status_code == 400
    assert post(web, close, password=PASSWORD, user_id=other.pk).status_code == 400
    assert native.get(PROFILE).status_code == 200
    assert post(web, close, password=PASSWORD).status_code == 200
    assert post(web, close, password=PASSWORD).status_code == 401
    assert web.get(PROFILE).status_code == 401
    assert native.get(PROFILE).status_code == 401
    assert post(Client(), "/api/v1/auth/login", email=EMAIL, password=PASSWORD).status_code == 401
    assert login(other.email).get(PROFILE).status_code == 200


def test_stale_tab_cannot_edit_the_next_customers_profile(web):
    previous = web.get(PROFILE).json()["id"]
    other = customer("other@example.test")
    assert post(web, "/api/v1/auth/login", email=other.email, password=PASSWORD).status_code == 200
    response = web.post(PROFILE, {"name": "Stale edit"}, HTTP_X_IDENTITY_ID=str(previous))
    assert response.status_code == 401
    assert web.get(PROFILE).json()["name"] == ""


def test_existing_email_cannot_be_claimed(web, mailoutbox, django_capture_on_commit_callbacks):
    other = customer("other@example.test")
    with django_capture_on_commit_callbacks(execute=True):
        response = post(web, ACCOUNT + "email", email=other.email.upper(), password=PASSWORD)
        assert response.status_code == 200
    assert not mailoutbox
    assert web.get(PROFILE).json()["email"] == EMAIL
    assert login(other.email).get(PROFILE).json()["email"] == other.email

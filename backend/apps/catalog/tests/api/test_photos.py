from io import BytesIO
from urllib.parse import urlsplit

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from PIL import Image

from apps.accounts.tests.test_lifecycle import post

from .test_workspace_menu import LIVE, MENU, PUBLISH, chicken, partner, preview

PHOTO = "/api/v1/workspace/menu/photo"


def upload(browser, grant, draft, color="red"):
    stream = BytesIO()
    Image.new("RGB", (20, 20), color).save(stream, "PNG")
    return browser.post(
        PHOTO,
        {
            "grant_id": grant,
            "revision": draft["revision"],
            "item_id": chicken(draft)["id"],
            "photo": SimpleUploadedFile("dish.png", stream.getvalue(), "image/png"),
        },
    )


def test_private_upload_becomes_visible_only_with_published_dish(client, seeded):
    grant = partner(client, seeded)
    guest = Client()
    original = preview(client, grant)
    response = upload(client, grant, original)
    assert response.status_code == 200
    draft = response.json()
    assert draft == preview(client, grant)
    url = urlsplit(chicken(draft)["image_url"])
    assert url.scheme == "https"
    assert guest.get(url.path).status_code == 404
    assert chicken(guest.get(LIVE).json())["image_url"] is None
    params = {"grant_id": grant, "item_id": chicken(draft)["id"]}
    private = client.get(PHOTO, params)
    assert private.status_code == 200
    assert private["Content-Type"] == "image/jpeg"
    assert "no-store" in private["Cache-Control"]
    assert guest.get(PHOTO, params).status_code in (401, 403)
    published = post(client, PUBLISH, grant_id=grant, revision=draft["revision"])
    assert published.status_code == 200
    assert chicken(guest.get(LIVE).json())["image_url"] == url.geturl()
    assert guest.get(url.path).content == private.content


def test_replacement_keeps_live_photo_until_successful_publication(client, seeded, cafe):
    grant = partner(client, seeded)
    guest = Client()
    original = preview(client, grant)
    red = upload(client, grant, original).json()
    live = post(client, PUBLISH, grant_id=grant, revision=red["revision"]).json()
    url = urlsplit(chicken(live)["image_url"]).path
    first = guest.get(url).content
    assert upload(client, grant, original).status_code == 409
    other = Client()
    outsider = partner(other, cafe)
    assert (
        other.get(PHOTO, {"grant_id": outsider, "item_id": chicken(live)["id"]}).status_code == 404
    )
    assert upload(other, outsider, live).status_code == 404
    assert upload(other, grant, live).status_code == 403
    blue = upload(client, grant, live, "blue").json()
    replacement = urlsplit(chicken(blue)["image_url"]).path
    chicken(blue)["name"]["ar"] = ""
    incomplete = post(client, MENU, grant_id=grant, **blue).json()
    assert post(client, PUBLISH, grant_id=grant, revision=incomplete["revision"]).status_code == 400
    assert guest.get(url).content == first
    assert guest.get(replacement).status_code == 404
    chicken(incomplete)["name"]["ar"] = "رامن الدجاج"
    saved = post(client, MENU, grant_id=grant, **incomplete).json()
    assert post(client, PUBLISH, grant_id=grant, revision=saved["revision"]).status_code == 200
    assert guest.get(url).status_code == 404
    photo = guest.get(replacement)
    assert photo.status_code == 200 and photo.content != first
    seeded.suspended = True
    seeded.save()
    assert guest.get(replacement).status_code == 404


def test_invalid_media_and_unapproved_host_cannot_change_draft(client, seeded, settings):
    grant = partner(client, seeded)
    draft = preview(client, grant)
    params = {"grant_id": grant, "revision": draft["revision"], "item_id": chicken(draft)["id"]}
    stream = BytesIO()
    Image.new("RGB", (1, 1)).save(stream, "PNG")
    for content, mime in [
        (b"not an image", "image/jpeg"),
        (stream.getvalue(), "image/jpeg"),
        (stream.getvalue() + bytes(5 * 1024 * 1024), "image/png"),
    ]:
        photo = SimpleUploadedFile("bad.png", content, mime)
        assert client.post(PHOTO, {**params, "photo": photo}).status_code in (400, 413)
    settings.CATALOG_MEDIA_ORIGIN = "http://insecure.example"
    assert upload(client, grant, draft).status_code == 503
    assert preview(client, grant) == draft
    chicken(draft)["image_url"] = "https://other.example/test.jpg"
    assert post(client, MENU, grant_id=grant, **draft).status_code == 400


def test_publication_rechecks_the_approved_photo_origin(client, seeded, settings):
    grant = partner(client, seeded)
    draft = upload(client, grant, preview(client, grant)).json()
    settings.CATALOG_MEDIA_ORIGIN = "https://new.example.org"
    assert post(client, PUBLISH, grant_id=grant, revision=draft["revision"]).status_code == 400
    assert chicken(Client().get(LIVE).json())["image_url"] is None
    saved = upload(client, grant, draft, "blue").json()
    assert post(client, PUBLISH, grant_id=grant, revision=saved["revision"]).status_code == 200
    assert chicken(Client().get(LIVE).json())["image_url"].startswith("https://new.example.org/")

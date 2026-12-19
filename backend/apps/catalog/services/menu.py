import re

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction

from ..models import MenuDraft, MenuItem, MenuSection, Restaurant
from ..serializers.catalog import ItemSerializer, NameSerializer
from ..validators.catalog import validate_currency
from .onboarding import _application


class MenuError(Exception):
    def __init__(self, code="invalid_menu", status=400):
        super().__init__(code)
        self.code = code
        self.status = status


def _initial_sections(restaurant_id):
    sections = MenuSection.objects.filter(restaurant_id=restaurant_id).prefetch_related("items")
    return [
        {
            "id": str(section.pk),
            "name": dict(NameSerializer(section).data),
            "visible": section.is_visible,
            "archived": False,
            "items": [
                {**ItemSerializer(item).data, "visible": item.is_visible, "groups": []}
                for item in section.items.all()
            ],
        }
        for section in sections
    ]


def preview(restaurant_id):
    try:
        draft = MenuDraft.objects.get(restaurant_id=restaurant_id)
    except MenuDraft.DoesNotExist:
        return {"revision": 1, "sections": _initial_sections(restaurant_id)}
    return {"revision": draft.revision, "sections": draft.sections}


def _translations(values, *, publish):
    if not isinstance(values, dict) or set(values) != {"ar", "en"}:
        raise MenuError()
    for text in values.values():
        if not isinstance(text, str) or "\x00" in text:
            raise MenuError()
        try:
            text.encode()
        except UnicodeEncodeError as exc:
            raise MenuError() from exc
        if publish and not text.strip():
            raise MenuError("incomplete_menu")


def _price(price):
    if (
        not isinstance(price, dict)
        or set(price) != {"amount", "currency"}
        or not isinstance(price["amount"], str)
        or not re.fullmatch(r"(?:0|[1-9][0-9]{0,9})\.[0-9]{2}", price["amount"])
        or not isinstance(price["currency"], str)
    ):
        raise MenuError("invalid_price")
    try:
        validate_currency(price["currency"])
    except ValidationError as exc:
        raise MenuError("invalid_price") from exc


def _entries(entries, originals):
    if not isinstance(entries, list) or len(entries) != len(originals):
        raise MenuError()
    for entry, original in zip(entries, originals, strict=True):
        if (
            not isinstance(entry, dict)
            or set(entry) != set(original)
            or entry["id"] != original["id"]
            or entry["visible"] is not original["visible"]
        ):
            raise MenuError()
        yield entry, original


def _validate(sections, originals, *, publish):
    for section, old_section in _entries(sections, originals):
        if section["archived"] is not old_section["archived"]:
            raise MenuError()
        _translations(section["name"], publish=publish)
        for item, old_item in _entries(section["items"], old_section["items"]):
            if item["image_url"] != old_item["image_url"] or item["groups"] != []:
                raise MenuError()
            _translations(item["name"], publish=publish)
            _translations(item["description"], publish=publish)
            _price(item["price"])


def _publish(restaurant, sections):
    for section in sections:
        MenuSection.objects.filter(pk=section["id"], restaurant=restaurant).update(
            name_ar=section["name"]["ar"], name_en=section["name"]["en"]
        )
        for item in section["items"]:
            MenuItem.objects.filter(pk=item["id"], section__restaurant=restaurant).update(
                name_ar=item["name"]["ar"],
                name_en=item["name"]["en"],
                description_ar=item["description"]["ar"],
                description_en=item["description"]["en"],
                price_amount=item["price"]["amount"],
                currency=item["price"]["currency"],
                image_url=item["image_url"],
            )


@transaction.atomic
def save_draft(restaurant, revision, sections):
    # A concurrent first edit can be invisible in our repeatable-read snapshot
    # even after acquiring the restaurant lock. Never overwrite the winning draft.
    values = {"revision": revision + 1, "sections": sections}
    if revision == 1:
        try:
            MenuDraft.objects.create(restaurant=restaurant, **values)
        except IntegrityError as exc:
            if getattr(exc.__cause__, "sqlstate", None) == "23505":
                raise MenuError("stale_revision", 409) from exc
            raise
    elif not MenuDraft.objects.filter(restaurant=restaurant, revision=revision).update(**values):
        raise MenuError("stale_revision", 409)
    return values


@transaction.atomic
def change(restaurant_id, data, *, publish):
    restaurant = Restaurant.objects.select_for_update().get(pk=restaurant_id)
    if publish and (restaurant.suspended or _application(restaurant).state != "approved"):
        raise MenuError("not_approved", 403)
    current = preview(restaurant_id)
    revision = data["revision"]
    if type(revision) is not int or revision != current["revision"]:
        raise MenuError("stale_revision", 409)
    sections = current["sections"] if publish else data["sections"]
    _validate(sections, current["sections"], publish=publish)
    result = save_draft(restaurant, revision, sections)
    if publish:
        _publish(restaurant, sections)
    return result

import re
from uuid import uuid4

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction

from ..models import MenuDraft, MenuItem, MenuSection, Restaurant
from ..serializers.catalog import ItemSerializer, NameSerializer
from ..validators.catalog import validate_currency, validate_dish_photo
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
                {**ItemSerializer(item).data, "visible": item.is_visible, "groups": item.groups}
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


def _entries(entries, originals, fields, *, allow_removal=False):
    """Only null requests a new ID. Existing IDs must stay under their original parent."""
    if not isinstance(entries, list):
        raise MenuError()
    remaining = {row["id"]: row for row in originals}
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) != fields:
            raise MenuError()
        key = entry["id"]
        if key is None:
            entry["id"] = str(uuid4())
            yield entry, {}
        elif isinstance(key, str) and key in remaining:
            yield entry, remaining.pop(key)
        else:
            raise MenuError()
    if remaining and not allow_removal:
        raise MenuError()


def _validate_groups(groups, originals, *, publish):
    group_fields = {"id", "name", "min", "max", "choices"}
    choice_fields = {"id", "name", "available", "delta"}
    if not isinstance(groups, list) or len(groups) > 20:
        raise MenuError()
    for group, old_group in _entries(groups, originals, group_fields, allow_removal=True):
        _translations(group["name"], publish=publish)
        choices = group["choices"]
        minimum, maximum = group["min"], group["max"]
        if (
            not isinstance(choices, list)
            or type(minimum) is not int
            or type(maximum) is not int
            or not 1 <= maximum <= len(choices) <= 40
            or not 0 <= minimum <= maximum
        ):
            raise MenuError()
        previous = old_group.get("choices", [])
        for choice, _ in _entries(choices, previous, choice_fields, allow_removal=True):
            _translations(choice["name"], publish=publish)
            if (
                type(choice["available"]) is not bool
                or not isinstance(choice["delta"], str)
                or not re.fullmatch(r"(?:0|[1-9][0-9]{0,5})\.[0-9]{2}", choice["delta"])
            ):
                raise MenuError()
        if minimum > sum(choice["available"] for choice in choices):
            raise MenuError()


def _validate(sections, originals, *, publish):
    section_fields = {"id", "name", "visible", "archived", "items"}
    item_fields = {"id", "name", "description", "price", "image_url", "visible", "groups"}
    for section, old_section in _entries(sections, originals, section_fields):
        if type(section["archived"]) is not bool or type(section["visible"]) is not bool:
            raise MenuError()
        _translations(section["name"], publish=publish)
        for item, old_item in _entries(section["items"], old_section.get("items", []), item_fields):
            if type(item["visible"]) is not bool or item["image_url"] != old_item.get("image_url"):
                raise MenuError()
            if publish and item["image_url"]:
                try:
                    validate_dish_photo(item["image_url"])
                except (ValidationError, ValueError) as exc:
                    raise MenuError("invalid_photo") from exc
            _translations(item["name"], publish=publish)
            _translations(item["description"], publish=publish)
            _price(item["price"])
            _validate_groups(item["groups"], old_item.get("groups", []), publish=publish)


def _publish(restaurant, sections):
    for index, section in enumerate(sections):
        parent, _ = MenuSection.objects.update_or_create(
            pk=section["id"],
            restaurant=restaurant,
            defaults={
                "name_ar": section["name"]["ar"],
                "name_en": section["name"]["en"],
                "sort_order": index,
                "is_visible": section["visible"] and not section["archived"],
            },
        )
        for position, item in enumerate(section["items"]):
            MenuItem.objects.update_or_create(
                pk=item["id"],
                section=parent,
                defaults={
                    "name_ar": item["name"]["ar"],
                    "name_en": item["name"]["en"],
                    "description_ar": item["description"]["ar"],
                    "description_en": item["description"]["en"],
                    "price_amount": item["price"]["amount"],
                    "currency": item["price"]["currency"],
                    "groups": item["groups"],
                    "image_url": item["image_url"],
                    "sort_order": position,
                    "is_visible": item["visible"],
                },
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

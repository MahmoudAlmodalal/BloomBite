import json
import re
from hashlib import sha256

from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.urls import path

from apps.accounts.core import endpoint, error

from .models import CartMutation
from .services import lock_cart, reprice, require_active_customer


def snapshot(current):
    return JsonResponse({"revision": current.revision, "lines": current.lines})


@endpoint(("GET", "POST"), access="customer")
@transaction.atomic
def cart(request):
    if not require_active_customer(request):
        return error("unauthorized", 401)
    current = lock_cart(request)
    if request.method == "GET":
        return snapshot(current)

    data = request.data
    mutation_id = data.get("mutation_id")
    if (
        set(data) != {"revision", "mutation_id", "lines"}
        or type(data["revision"]) is not int
        or not isinstance(mutation_id, str)
        or not re.fullmatch(r"[a-zA-Z0-9_.:-]{1,128}", mutation_id)
    ):
        return error("invalid_cart")
    fields = {"restaurant_id", "item_id", "quantity", "selections"}
    if not isinstance(data["lines"], list) or any(
        not isinstance(line, dict) or set(line) != fields for line in data["lines"]
    ):
        return error("invalid_cart")
    fingerprint = sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
    receipt = CartMutation.objects.filter(cart=current, mutation_id=mutation_id).first()
    if receipt and receipt.fingerprint == fingerprint:
        # Another device may have edited the cart since the lost response.
        return snapshot(current)
    if receipt or data["revision"] != current.revision:
        return error("stale_cart", 409)

    try:
        current.lines = reprice(data["lines"])
    except ValueError:
        return error("invalid_cart")
    current.revision += 1
    try:
        current.save(force_insert=current.revision == 1)
    except IntegrityError:
        # Two devices can race to insert the very first cart under repeatable read.
        return error("retry", 409)
    CartMutation.objects.create(cart=current, mutation_id=mutation_id, fingerprint=fingerprint)
    return snapshot(current)


urlpatterns = [path("account/cart", cart)]

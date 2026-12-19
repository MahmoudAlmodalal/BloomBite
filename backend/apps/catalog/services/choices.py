from collections import Counter
from decimal import Decimal


def calculate(item, data):
    if not isinstance(data, dict) or set(data) != {"quantity", "selections"}:
        raise ValueError
    quantity = data["quantity"]
    selections = data["selections"]
    if type(quantity) is not int or not 1 <= quantity <= 99 or not isinstance(selections, list):
        raise ValueError

    prices = {
        (group["id"], choice["id"]): Decimal(choice["delta"])
        for group in item.groups
        for choice in group["choices"]
        if choice["available"]
    }
    amount = item.price_amount
    counts = Counter()
    for selection in selections:
        if (
            not isinstance(selection, dict)
            or set(selection) != {"group_id", "choice_id"}
            or not all(isinstance(value, str) for value in selection.values())
        ):
            raise ValueError
        price = prices.pop((selection["group_id"], selection["choice_id"]), None)
        if price is None:
            raise ValueError
        amount += price
        counts[selection["group_id"]] += 1
    for group in item.groups:
        if not group["min"] <= counts[group["id"]] <= group["max"]:
            raise ValueError
    return amount * quantity

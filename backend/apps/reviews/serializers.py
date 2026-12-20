"""Serialization helpers for customer order reviews."""


def _iso(value):
    return value.isoformat() if value is not None else None


def serialize_review(review):
    return {
        "id": str(review.id),
        "order_id": str(review.order_id),
        "customer_id": review.customer_id,
        "restaurant_id": str(review.restaurant_id),
        "rating": review.rating,
        "text": review.text,
        "status": review.status,
        "published_at": _iso(review.published_at),
        "created_at": _iso(review.created_at),
        "updated_at": _iso(review.updated_at),
    }

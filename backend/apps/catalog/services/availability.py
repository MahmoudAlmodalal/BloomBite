def availability(restaurant):
    """Without an operating schedule or stock restrictions, all dishes are available."""
    return {"open": True, "paused": False, "sold_out": []}

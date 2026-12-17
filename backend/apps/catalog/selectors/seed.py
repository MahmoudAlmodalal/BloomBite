from ..models import Restaurant


def restaurant_for_slug(slug):
    return Restaurant.objects.filter(slug=slug).first()


def existing_entry(entry):
    return type(entry).objects.filter(pk=entry.pk).first()

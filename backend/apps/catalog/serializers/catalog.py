from rest_framework import serializers


class NameSerializer(serializers.Serializer):
    ar = serializers.CharField(source="name_ar")
    en = serializers.CharField(source="name_en")


class DescriptionSerializer(serializers.Serializer):
    ar = serializers.CharField(source="description_ar")
    en = serializers.CharField(source="description_en")


class PriceSerializer(serializers.Serializer):
    amount = serializers.DecimalField(
        source="price_amount", max_digits=12, decimal_places=2, coerce_to_string=True
    )
    currency = serializers.CharField()


class ItemSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = NameSerializer(source="*")
    description = DescriptionSerializer(source="*")
    price = PriceSerializer(source="*")
    image_url = serializers.URLField(allow_null=True)


class SectionSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = NameSerializer(source="*")
    items = ItemSerializer(many=True)


class RestaurantSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    slug = serializers.CharField()
    name = NameSerializer(source="*")
    description = DescriptionSerializer(source="*")
    cover_url = serializers.URLField(allow_null=True)


class MenuSerializer(RestaurantSerializer):
    sections = SectionSerializer(many=True)

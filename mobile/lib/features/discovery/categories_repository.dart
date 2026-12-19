import 'dart:convert';

import 'package:http/http.dart' as http;

import '../catalog/catalog_repository.dart';
import '../delivery/destination.dart';
import 'discovery_repository.dart';

class MarketplaceCategory {
  const MarketplaceCategory({
    required this.id,
    required this.slug,
    required this.name,
    required this.imageUrl,
    required this.sortOrder,
    required this.items,
  });

  final String id;
  final String slug;
  final LocalizedText name;
  final String? imageUrl;
  final int sortOrder;
  final List<DiscoveryTarget> items;
}

abstract interface class CategoriesRepository {
  Future<List<MarketplaceCategory>> fetchCategories({
    String? latitude,
    String? longitude,
    String? slug,
  });
}

class CategoriesUnavailable implements Exception {
  const CategoriesUnavailable();
}

class HttpCategoriesRepository implements CategoriesRepository {
  const HttpCategoriesRepository({
    this.origin = const String.fromEnvironment(
      'CATALOG_API_BASE_URL',
      defaultValue: 'http://127.0.0.1:8000',
    ),
    this.client,
    this.timeout = const Duration(seconds: 12),
  });

  final String origin;
  final http.Client? client;
  final Duration timeout;

  @override
  Future<List<MarketplaceCategory>> fetchCategories({
    String? latitude,
    String? longitude,
    String? slug,
  }) async {
    if ((latitude == null) != (longitude == null)) {
      throw const FormatException('Invalid location');
    }
    if (latitude != null &&
        (coordinate(latitude, 90) == null ||
            coordinate(longitude!, 180) == null)) {
      throw const FormatException('Invalid location');
    }
    final lat = latitude?.trim();
    final lon = longitude?.trim();
    final base = Uri.parse(origin);
    final uri = base.replace(
      pathSegments: const ['api', 'v1', 'discovery', 'categories'],
      queryParameters: {'latitude': ?lat, 'longitude': ?lon, 'slug': ?slug},
    );
    final request = http.Request('GET', uri)..followRedirects = false;
    final transport = client ?? http.Client();
    final http.Response response;
    try {
      response = await transport
          .send(request)
          .then(http.Response.fromStream)
          .timeout(timeout);
    } finally {
      if (client == null) transport.close();
    }
    final type = response.headers['content-type']
        ?.split(';')
        .first
        .trim()
        .toLowerCase();
    if (type != 'application/json') {
      throw const FormatException('Expected categories JSON');
    }
    final body = _object(jsonDecode(utf8.decode(response.bodyBytes)));
    if (response.statusCode == 404) return const [];
    if (response.statusCode != 200) {
      throw const CategoriesUnavailable();
    }
    final raw = body['items'];
    if (raw is! List) {
      throw const FormatException('Invalid categories list');
    }
    return raw.map((entry) => _category(_object(entry))).toList();
  }
}

typedef _Json = Map<String, dynamic>;

_Json _object(Object? value) =>
    value is _Json ? value : throw const FormatException('Expected object');

String _string(Object? value) => value is String && value.trim().isNotEmpty
    ? value
    : throw const FormatException('Expected non-empty string');

bool _bool(Object? value) =>
    value is bool ? value : throw const FormatException('Expected boolean');

LocalizedText _localized(Object? value) {
  final json = _object(value);
  return LocalizedText(ar: _string(json['ar']), en: _string(json['en']));
}

DiscoveryTarget _target(_Json json) {
  final availability = _object(json['availability']);
  final type = json['type'];
  if (type == 'restaurant') {
    return DiscoveryRestaurant(
      id: _string(json['id']).toLowerCase(),
      slug: _string(json['slug']),
      name: _localized(json['name']),
      description: _localized(json['description']),
      imageUrl: json['image_url'] as String?,
      open: _bool(availability['open']),
      paused: _bool(availability['paused']),
    );
  }
  if (type == 'product') {
    final restaurant = _object(json['restaurant']);
    return DiscoveryProduct(
      id: _string(json['id']).toLowerCase(),
      restaurantId: _string(restaurant['id']).toLowerCase(),
      restaurantSlug: _string(restaurant['slug']),
      restaurantName: _localized(restaurant['name']),
      name: _localized(json['name']),
      description: _localized(json['description']),
      imageUrl: json['image_url'] as String?,
      price: Price.fromJson(_object(json['price'])),
      open: _bool(availability['open']),
      paused: _bool(availability['paused']),
      inStock: _bool(availability['in_stock']),
    );
  }
  throw const FormatException('Invalid discovery target');
}

MarketplaceCategory _category(_Json json) {
  final rawItems = json['items'];
  if (rawItems is! List || rawItems.isEmpty) {
    throw const FormatException('Expected non-empty category items');
  }
  final sortOrder = json['sort_order'];
  if (sortOrder is! int || sortOrder < 0) {
    throw const FormatException('Invalid sort order');
  }
  return MarketplaceCategory(
    id: _string(json['id']).toLowerCase(),
    slug: _string(json['slug']),
    name: _localized(json['name']),
    imageUrl: json['image_url'] as String?,
    sortOrder: sortOrder,
    items: rawItems.map((entry) => _target(_object(entry))).toList(),
  );
}

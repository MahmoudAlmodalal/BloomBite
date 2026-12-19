import 'dart:convert';

import 'package:http/http.dart' as http;

import '../catalog/catalog_repository.dart';
import '../delivery/destination.dart';

sealed class DiscoveryTarget {
  const DiscoveryTarget({
    required this.id,
    required this.name,
    required this.description,
    required this.imageUrl,
  });

  final String id;
  final LocalizedText name, description;
  final String? imageUrl;
}

final class DiscoveryRestaurant extends DiscoveryTarget {
  const DiscoveryRestaurant({
    required super.id,
    required this.slug,
    required super.name,
    required super.description,
    required super.imageUrl,
    required this.open,
    required this.paused,
  });

  final String slug;
  final bool open, paused;
}

final class DiscoveryProduct extends DiscoveryTarget {
  const DiscoveryProduct({
    required super.id,
    required this.restaurantId,
    required this.restaurantSlug,
    required this.restaurantName,
    required super.name,
    required super.description,
    required super.imageUrl,
    required this.price,
    required this.open,
    required this.paused,
    required this.inStock,
    this.requiresChoices = false,
  });

  final String restaurantId, restaurantSlug;
  final LocalizedText restaurantName;
  final Price price;
  final bool open, paused, inStock, requiresChoices;
}

enum DiscoverySort {
  relevance('relevance'),
  priceAsc('price_asc'),
  priceDesc('price_desc');

  const DiscoverySort(this.wire);
  final String wire;
}

final class DiscoveryPage {
  const DiscoveryPage({
    required this.items,
    required this.total,
    required this.offset,
    required this.limit,
    required this.hasMore,
  });

  final List<DiscoveryTarget> items;
  final int total, offset, limit;
  final bool hasMore;
}

abstract interface class DiscoveryRepository {
  Future<List<DiscoveryTarget>> search({
    required String query,
    String? latitude,
    String? longitude,
    int limit = 20,
  });
}

abstract interface class PagedDiscoveryRepository
    implements DiscoveryRepository {
  Future<DiscoveryPage> searchPage({
    required String query,
    String? latitude,
    String? longitude,
    String? minPrice,
    String? maxPrice,
    DiscoverySort sort = DiscoverySort.relevance,
    int limit = 20,
    int offset = 0,
  });
}

class DiscoveryUnavailable implements Exception {
  const DiscoveryUnavailable();
}

final _priceInput = RegExp(r'^(0|[1-9][0-9]{0,9})(?:\.[0-9]{1,2})?$');

bool isValidDiscoveryPrice(String value) => _priceInput.hasMatch(value);

int _priceCents(String value) {
  final parts = value.split('.');
  final whole = int.parse(parts[0]);
  final fraction = parts.length == 2 ? parts[1].padRight(2, '0') : '00';
  return whole * 100 + int.parse(fraction);
}

bool isValidDiscoveryPriceRange(String? minPrice, String? maxPrice) {
  if (minPrice != null && !isValidDiscoveryPrice(minPrice)) return false;
  if (maxPrice != null && !isValidDiscoveryPrice(maxPrice)) return false;
  if (minPrice != null && maxPrice != null) {
    return _priceCents(minPrice) <= _priceCents(maxPrice);
  }
  return true;
}

class HttpDiscoveryRepository implements PagedDiscoveryRepository {
  const HttpDiscoveryRepository({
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
  Future<List<DiscoveryTarget>> search({
    required String query,
    String? latitude,
    String? longitude,
    int limit = 20,
  }) async {
    final page = await searchPage(
      query: query,
      latitude: latitude,
      longitude: longitude,
      limit: limit,
    );
    return page.items;
  }

  @override
  Future<DiscoveryPage> searchPage({
    required String query,
    String? latitude,
    String? longitude,
    String? minPrice,
    String? maxPrice,
    DiscoverySort sort = DiscoverySort.relevance,
    int limit = 20,
    int offset = 0,
  }) async {
    final term = query.trim().replaceAll(RegExp(r'\s+'), ' ');
    if (term.isEmpty ||
        term.length > 80 ||
        limit < 1 ||
        limit > 50 ||
        offset < 0 ||
        offset > 10000) {
      throw const FormatException('Invalid discovery query');
    }
    if ((latitude == null) != (longitude == null)) {
      throw const FormatException('Invalid discovery location');
    }
    if (latitude != null &&
        (coordinate(latitude, 90) == null ||
            coordinate(longitude!, 180) == null)) {
      throw const FormatException('Invalid discovery location');
    }
    final min = minPrice?.trim();
    final max = maxPrice?.trim();
    final cleanMin = (min == null || min.isEmpty) ? null : min;
    final cleanMax = (max == null || max.isEmpty) ? null : max;
    if (!isValidDiscoveryPriceRange(cleanMin, cleanMax)) {
      throw const FormatException('Invalid discovery price range');
    }
    final lat = latitude?.trim();
    final lon = longitude?.trim();
    final base = Uri.parse(origin);
    if (!['http', 'https'].contains(base.scheme) ||
        base.host.isEmpty ||
        base.userInfo.isNotEmpty ||
        base.hasQuery ||
        base.hasFragment ||
        !['', '/'].contains(base.path)) {
      throw const FormatException('Expected a catalog origin');
    }
    final uri = base.replace(
      pathSegments: const ['api', 'v1', 'discovery', 'search'],
      queryParameters: {
        'q': term,
        'latitude': ?lat,
        'longitude': ?lon,
        'min_price': ?cleanMin,
        'max_price': ?cleanMax,
        if (sort != DiscoverySort.relevance) 'sort': sort.wire,
        'limit': '$limit',
        if (offset > 0) 'offset': '$offset',
      },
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
      throw const FormatException('Expected discovery JSON');
    }
    final body = _object(jsonDecode(utf8.decode(response.bodyBytes)));
    if (response.statusCode != 200) {
      final error = _object(body['error']);
      _string(error['code']);
      _string(error['request_id'], _uuid);
      if (response.statusCode == 400 || response.statusCode == 503) {
        throw const DiscoveryUnavailable();
      }
      throw const FormatException('Discovery request failed');
    }
    final items = _targets(body);
    if (body.containsKey('total') ||
        body.containsKey('offset') ||
        body.containsKey('limit') ||
        body.containsKey('has_more')) {
      final total = _int(body['total'], 0, 1000000);
      final respOffset = _int(body['offset'], 0, 10000);
      final respLimit = _int(body['limit'], 1, 50);
      final hasMore = _bool(body['has_more']);
      return DiscoveryPage(
        items: items,
        total: total,
        offset: respOffset,
        limit: respLimit,
        hasMore: hasMore,
      );
    }
    return DiscoveryPage(
      items: items,
      total: items.length,
      offset: offset,
      limit: limit,
      hasMore: false,
    );
  }
}

typedef _Json = Map<String, dynamic>;

_Json _object(Object? value) =>
    value is _Json ? value : throw const FormatException('Expected object');

String _string(Object? value, [RegExp? pattern]) {
  if (value is! String ||
      value.trim().isEmpty ||
      (pattern != null && !pattern.hasMatch(value))) {
    throw const FormatException('Invalid discovery field');
  }
  return value;
}

bool _bool(Object? value) =>
    value is bool ? value : throw const FormatException('Expected boolean');

int _int(Object? value, int min, int max) =>
    value is int && value >= min && value <= max
    ? value
    : throw const FormatException('Invalid integer');

final _uuid = RegExp(r'^[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$');
final _slug = RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$');
final _amount = RegExp(r'^(0|[1-9][0-9]{0,9})\.[0-9]{2}$');
final _currency = RegExp(r'^[A-Z]{3}$');
final _media = RegExp(r'^https://[^/?#@\s]+(?:[/?#][^\s]*)?$');

String _id(_Json json) => _string(json['id'], _uuid).toLowerCase();

String _slugOf(_Json json) {
  final slug = _string(json['slug'], _slug);
  if (slug.length > 80) throw const FormatException('Invalid slug');
  return slug;
}

LocalizedText _localized(Object? value) {
  final json = _object(value);
  return LocalizedText(ar: _string(json['ar']), en: _string(json['en']));
}

String? _image(_Json json) {
  if (!json.containsKey('image_url')) {
    throw const FormatException('Missing image field');
  }
  final value = json['image_url'];
  if (value == null) return null;
  final url = _string(value, _media);
  final uri = Uri.tryParse(url);
  if (uri == null || uri.host.isEmpty || uri.userInfo.isNotEmpty) {
    throw const FormatException('Invalid image');
  }
  return url;
}

Price _price(Object? value) {
  final json = _object(value);
  _string(json['amount'], _amount);
  _string(json['currency'], _currency);
  return Price.fromJson(json);
}

List<DiscoveryTarget> _targets(_Json body) {
  final raw = body['items'];
  if (raw is! List || raw.length > 50) {
    throw const FormatException('Invalid discovery results');
  }
  final seen = <String>{};
  final targets = <DiscoveryTarget>[];
  for (final entry in raw) {
    final json = _object(entry);
    final type = json['type'];
    final target = switch (type) {
      'restaurant' => _restaurant(json),
      'product' => _product(json),
      _ => throw const FormatException('Invalid discovery target'),
    };
    if (!seen.add('$type:${target.id}')) {
      throw const FormatException('Duplicate discovery identity');
    }
    targets.add(target);
  }
  return targets;
}

DiscoveryRestaurant _restaurant(_Json json) {
  final availability = _object(json['availability']);
  return DiscoveryRestaurant(
    id: _id(json),
    slug: _slugOf(json),
    name: _localized(json['name']),
    description: _localized(json['description']),
    imageUrl: _image(json),
    open: _bool(availability['open']),
    paused: _bool(availability['paused']),
  );
}

DiscoveryProduct _product(_Json json) {
  final restaurant = _object(json['restaurant']);
  final availability = _object(json['availability']);
  return DiscoveryProduct(
    id: _id(json),
    restaurantId: _id(restaurant),
    restaurantSlug: _slugOf(restaurant),
    restaurantName: _localized(restaurant['name']),
    name: _localized(json['name']),
    description: _localized(json['description']),
    imageUrl: _image(json),
    price: _price(json['price']),
    open: _bool(availability['open']),
    paused: _bool(availability['paused']),
    inStock: _bool(availability['in_stock']),
    requiresChoices: json.containsKey('requires_choices')
        ? _bool(json['requires_choices'])
        : false,
  );
}

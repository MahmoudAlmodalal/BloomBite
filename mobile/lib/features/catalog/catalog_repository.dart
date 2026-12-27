import 'dart:convert';

import 'package:http/http.dart' as http;

abstract interface class CatalogRepository {
  Future<List<Restaurant>> listRestaurants();
  Future<Menu> getMenu(String slug);
  Future<Product> getProduct(String restaurantId, String itemId);
  Future<Price> calculate(
    String restaurantId,
    String itemId,
    int quantity,
    List<Map<String, String>> selections,
  );
}

/// Only a documented invalid or unpublished listing is unavailable.
/// Transport, service and decoding failures can be retried.
class CatalogUnavailable implements Exception {
  const CatalogUnavailable({this.product = false});
  final bool product;
}

class HttpCatalogRepository implements CatalogRepository {
  const HttpCatalogRepository({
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
  Future<Price> calculate(
    String restaurantId,
    String itemId,
    int quantity,
    List<Map<String, String>> selections,
  ) async {
    return Price.fromJson(
      await _read(
        [restaurantId, 'products', itemId, 'calculate'],
        {'quantity': quantity, 'selections': selections},
      ),
    );
  }

  Future<_Json> _read([List<String> path = const [], _Json? data]) async {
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
      pathSegments: ['api', 'v1', 'restaurants', ...path],
    );
    final request = http.Request(data == null ? 'GET' : 'POST', uri)
      ..followRedirects = false;
    if (data != null) {
      request.headers['Content-Type'] = 'application/json';
      request.body = jsonEncode(data);
    }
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
      throw const FormatException('Expected catalog JSON');
    }
    final body = _object(jsonDecode(utf8.decode(response.bodyBytes)));
    if (response.statusCode == 200) return body;
    if (path.isNotEmpty) {
      final error = _object(body['error']);
      _string(error["request_id"], _uuid);
      if (path.length == 3 &&
          response.statusCode == 404 &&
          error['code'] == 'product_not_found') {
        throw const CatalogUnavailable(product: true);
      }
      if ((response.statusCode == 404 &&
              error['code'] == 'restaurant_not_found') ||
          (response.statusCode == 400 && error['code'] == 'invalid_slug')) {
        throw const CatalogUnavailable();
      }
    }
    throw const FormatException('Catalog request failed');
  }

  @override
  Future<List<Restaurant>> listRestaurants() async {
    final items = _list((await _read())['items'], Restaurant._fromJson);
    _unique(items.map((r) => r.slug));
    return items;
  }

  @override
  Future<Menu> getMenu(String slug) async {
    final json = await _read([slug]);
    final restaurant = Restaurant._fromJson(json);
    if (restaurant.slug != slug) {
      throw const FormatException('Wrong restaurant');
    }
    final sections = _list(
      json['sections'],
      (entry) => Section._fromJson(entry, origin),
    );
    _unique(sections.expand((s) => s.items.map((dish) => dish.id)));
    return Menu(
      id: restaurant.id,
      slug: slug,
      name: restaurant.name,
      description: restaurant.description,
      coverUrl: restaurant.coverUrl,
      sections: sections,
      availability: await _availability(restaurant.id),
    );
  }

  Future<MenuAvailability?> _availability(String restaurantId) async {
    try {
      final json = await _read([restaurantId, 'availability']);
      final ids = json['sold_out'];
      if (ids is! List) throw const FormatException('Invalid stock');
      return MenuAvailability(
        open: _bool(json['open']),
        paused: _bool(json['paused']),
        soldOut: ids.map((id) => _string(id, _uuid).toLowerCase()).toSet(),
      );
    } on CatalogUnavailable {
      // An intervening suspension or unpublish invalidates the entire menu.
      rethrow;
    } on Exception {
      // Older deployments may serve just the v1 menu. Never infer it is open.
      return null;
    }
  }

  @override
  Future<Product> getProduct(String restaurantId, String itemId) async {
    if (!_uuid.hasMatch(restaurantId) || !_uuid.hasMatch(itemId)) {
      throw const CatalogUnavailable(product: true);
    }
    final json = await _read([restaurantId, 'products', itemId]);
    final dish = Dish._fromJson(json, origin);
    if (_string(json['restaurant_id'], _uuid).toLowerCase() !=
            restaurantId.toLowerCase() ||
        dish.id != itemId.toLowerCase()) {
      throw const FormatException('Wrong product');
    }
    final availability = _object(json['availability']);
    final groups = _list(json['groups'], ChoiceGroup._fromJson);
    if (groups.length > 20) throw const FormatException('Too many groups');
    _unique(groups.expand((group) => group.choices.map((choice) => choice.id)));
    return Product(
      dish: dish,
      revision: _string(json['revision']),
      groups: groups,
      open: _bool(availability['open']),
      paused: _bool(availability['paused']),
      inStock: _bool(availability['in_stock']),
    );
  }
}

typedef _Json = Map<String, dynamic>;

_Json _object(Object? value) =>
    value is _Json ? value : throw const FormatException('Expected object');

bool _bool(Object? value) =>
    value is bool ? value : throw const FormatException('Expected boolean');

void _unique(Iterable<String> values) {
  final seen = <String>{};
  for (final value in values) {
    if (!seen.add(value)) {
      throw const FormatException('Duplicate catalog identity');
    }
  }
}

List<T> _list<T>(Object? value, T Function(_Json) decode) {
  if (value is! List) throw const FormatException('Expected list');
  final entries = value.map(_object).toList();
  _unique(entries.map(_id));
  return entries.map(decode).toList(growable: false);
}

String _string(Object? value, [RegExp? pattern]) {
  if (value is! String ||
      value.trim().isEmpty ||
      (pattern != null && !pattern.hasMatch(value))) {
    throw const FormatException('Invalid catalog field');
  }
  return value;
}

final _uuid = RegExp(r'^[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$');
String _id(_Json json) => _string(json['id'], _uuid).toLowerCase();

String? _image(_Json json, String key) {
  if (!json.containsKey(key)) {
    throw const FormatException('Missing image field');
  }
  if (json[key] == null) return null;
  final url = _string(
    json[key],
    RegExp(r'^https://[^/?#@\s]+(?:[/?#][^\s]*)?$'),
  );
  final uri = Uri.tryParse(url);
  if (uri == null || uri.host.isEmpty || uri.userInfo.isNotEmpty) {
    throw const FormatException('Invalid image');
  }
  return url;
}

class LocalizedText {
  const LocalizedText({required this.ar, required this.en});
  final String ar, en;
  factory LocalizedText._fromJson(Object? value) {
    final json = _object(value);
    return LocalizedText(ar: _string(json['ar']), en: _string(json['en']));
  }
}

class Restaurant {
  const Restaurant({
    required this.id,
    required this.slug,
    required this.name,
    required this.description,
    required this.coverUrl,
  });
  final String id, slug;
  final LocalizedText name, description;
  final String? coverUrl;
  factory Restaurant._fromJson(_Json json) {
    final slug = _string(json['slug'], RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$'));
    if (slug.length > 80) throw const FormatException('Invalid slug');
    return Restaurant(
      id: _id(json),
      slug: slug,
      name: LocalizedText._fromJson(json['name']),
      description: LocalizedText._fromJson(json['description']),
      coverUrl: _image(json, 'cover_url'),
    );
  }
}

class Menu extends Restaurant {
  const Menu({
    required super.id,
    required super.slug,
    required super.name,
    required super.description,
    required super.coverUrl,
    required this.sections,
    this.availability,
  });
  final List<Section> sections;
  final MenuAvailability? availability;
}

class MenuAvailability {
  const MenuAvailability({
    required this.open,
    required this.paused,
    required this.soldOut,
  });
  final bool open, paused;
  final Set<String> soldOut;
}

class Section {
  const Section({required this.id, required this.name, required this.items});
  final String id;
  final LocalizedText name;
  final List<Dish> items;
  factory Section._fromJson(_Json json, String origin) => Section(
    id: _id(json),
    name: LocalizedText._fromJson(json['name']),
    items: _list(json['items'], (item) => Dish._fromJson(item, origin)),
  );
}

class Dish {
  const Dish({
    required this.id,
    required this.name,
    required this.description,
    required this.price,
    required this.imageUrl,
  });
  final String id;
  final LocalizedText name, description;
  final Price price;
  final String? imageUrl;
  factory Dish._fromJson(_Json json, String origin) => Dish(
    id: _id(json),
    name: LocalizedText._fromJson(json['name']),
    description: LocalizedText._fromJson(json['description']),
    price: Price.fromJson(_object(json['price'])),
    imageUrl: _dishPhoto(json, origin),
  );
}

String? _dishPhoto(_Json json, String origin) {
  final image = _image(json, 'image_url');
  if (image == null) return null;
  final uri = Uri.parse(image);
  if (uri.pathSegments case ['api', 'v1', 'photos', final id]
      when !uri.hasQuery && !uri.hasFragment && _uuid.hasMatch(id)) {
    return Uri.parse(origin).replace(path: uri.path).toString();
  }
  return image;
}

class Price {
  const Price({required this.amount, required this.currency});
  final String amount, currency;
  int get cents => int.parse(amount.replaceFirst('.', ''));

  String formatCents(int value) =>
      "${value ~/ 100}.${(value % 100).toString().padLeft(2, '0')} $currency";

  factory Price.fromJson(Map<String, dynamic> json) => Price(
    amount: _string(json['amount'], RegExp(r'^(0|[1-9][0-9]{0,9})\.[0-9]{2}$')),
    currency: _string(json['currency'], RegExp(r'^[A-Z]{3}$')),
  );
}

class Product {
  const Product({
    required this.dish,
    required this.revision,
    required this.open,
    required this.paused,
    required this.inStock,
    this.groups = const [],
  });
  final Dish dish;
  final String revision;
  final bool open, paused, inStock;
  final List<ChoiceGroup> groups;
}

class ChoiceGroup {
  const ChoiceGroup(this.id, this.name, this.min, this.max, this.choices);
  final String id;
  final LocalizedText name;
  final int min, max;
  final List<ProductChoice> choices;

  factory ChoiceGroup._fromJson(_Json json) {
    final choices = _list(json['choices'], ProductChoice._fromJson);
    final min = json['min'];
    final max = json['max'];
    if (min is! int ||
        max is! int ||
        min < 0 ||
        min > max ||
        max < 1 ||
        max > choices.length ||
        choices.length > 40 ||
        min > choices.where((c) => c.available).length) {
      throw const FormatException('Invalid choice bounds');
    }
    return ChoiceGroup(
      _id(json),
      LocalizedText._fromJson(json['name']),
      min,
      max,
      choices,
    );
  }
}

class ProductChoice {
  const ProductChoice(this.id, this.name, this.delta, this.available);
  final String id;
  final LocalizedText name;
  final int delta;
  final bool available;

  factory ProductChoice._fromJson(_Json json) {
    final amount = _string(
      json['delta'],
      RegExp(r'^(0|[1-9][0-9]{0,5})\.[0-9]{2}$'),
    );
    return ProductChoice(
      _id(json),
      LocalizedText._fromJson(json['name']),
      int.parse(amount.replaceFirst('.', '')),
      _bool(json['available']),
    );
  }
}

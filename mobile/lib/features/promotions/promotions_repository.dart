import 'dart:convert';

import 'package:http/http.dart' as http;

class PromotionsUnavailable implements Exception {
  const PromotionsUnavailable();
}

class CouponOffer {
  const CouponOffer({
    required this.code,
    required this.title,
    required this.terms,
    required this.benefit,
    required this.targets,
    required this.minimumSpend,
    required this.currency,
    required this.usage,
    required this.expiresAt,
  });

  final String code;
  final String title;
  final String terms;
  final String benefit;
  final String targets;
  final String minimumSpend;
  final String currency;
  final String usage;
  final DateTime expiresAt;
}

class PromotionBanner {
  const PromotionBanner({
    required this.id,
    required this.title,
    required this.imageUrl,
    required this.restaurantId,
    required this.restaurantSlug,
    required this.itemId,
  });

  final int id;
  final String title;
  final String imageUrl;
  final String restaurantId;
  final String restaurantSlug;
  final String? itemId;
}

abstract interface class PromotionsRepository {
  Future<List<CouponOffer>> coupons({required String locale});
  Future<List<PromotionBanner>> banners({required String locale});
  Future<PromotionBanner?> banner(int id, {required String locale});
}

class HttpPromotionsRepository implements PromotionsRepository {
  const HttpPromotionsRepository({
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
  Future<List<CouponOffer>> coupons({required String locale}) async {
    final json = await _get(
      const ['api', 'v1', 'promotions', 'coupons'],
      locale: locale,
    );
    if (json == null) return const [];
    final raw = json['coupons'];
    if (raw is! List) throw const FormatException('Invalid coupons list');
    return raw.map((entry) => _decodeCoupon(_object(entry))).toList(growable: false);
  }

  @override
  Future<List<PromotionBanner>> banners({required String locale}) async {
    final json = await _get(
      const ['api', 'v1', 'promotions', 'banners'],
      locale: locale,
    );
    if (json == null) return const [];
    final raw = json['banners'];
    if (raw is! List) throw const FormatException('Invalid banners list');
    return raw.map((entry) => _decodeBanner(_object(entry))).toList(growable: false);
  }

  @override
  Future<PromotionBanner?> banner(int id, {required String locale}) async {
    if (id <= 0) return null;
    final json = await _get(
      ['api', 'v1', 'promotions', 'banners', '$id'],
      locale: locale,
      allowNotFound: true,
    );
    if (json == null) return null;
    return _decodeBanner(json);
  }

  Future<_Json?> _get(
    List<String> pathSegments, {
    required String locale,
    bool allowNotFound = false,
  }) async {
    final safeLocale = locale == 'ar' ? 'ar' : 'en';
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
      pathSegments: pathSegments,
      queryParameters: {'locale': safeLocale},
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
      throw const FormatException('Expected promotions JSON');
    }
    if (allowNotFound && response.statusCode == 404) {
      return null;
    }
    if (response.statusCode != 200) {
      if (response.statusCode == 503 || response.statusCode == 400) {
        throw const PromotionsUnavailable();
      }
      throw const FormatException('Promotions request failed');
    }
    return _object(jsonDecode(utf8.decode(response.bodyBytes)));
  }
}

typedef _Json = Map<String, dynamic>;

_Json _object(Object? value) =>
    value is _Json ? value : throw const FormatException('Expected object');

String _string(Object? value, [RegExp? pattern]) {
  if (value is! String ||
      value.trim().isEmpty ||
      (pattern != null && !pattern.hasMatch(value))) {
    throw const FormatException('Invalid promotions field');
  }
  return value;
}

String _optionalString(Object? value) =>
    value is String ? value : throw const FormatException('Expected string');

final _uuid = RegExp(r'^[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$');
final _slug = RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$');
final _amount = RegExp(r'^(0|[1-9][0-9]{0,9})\.[0-9]{2}$');
final _currency = RegExp(r'^[A-Z]{3}$');
final _media = RegExp(r'^https://[^/?#@\s]+(?:[/?#][^\s]*)?$');

String _httpsUrl(Object? value) {
  final url = _string(value, _media);
  final uri = Uri.tryParse(url);
  if (uri == null || uri.host.isEmpty || uri.userInfo.isNotEmpty) {
    throw const FormatException('Invalid banner image URL');
  }
  return url;
}

CouponOffer _decodeCoupon(_Json json) {
  final expiresRaw = _string(json['expires_at']);
  final expiresAt = DateTime.tryParse(expiresRaw);
  if (expiresAt == null) {
    throw const FormatException('Invalid coupon expiry');
  }
  return CouponOffer(
    code: _string(json['code']),
    title: _string(json['title']),
    terms: _optionalString(json['terms']),
    benefit: _string(json['benefit']),
    targets: _string(json['targets']),
    minimumSpend: _string(json['minimum_spend'], _amount),
    currency: _string(json['currency'], _currency),
    usage: _string(json['usage']),
    expiresAt: expiresAt,
  );
}

PromotionBanner _decodeBanner(_Json json) {
  final id = json['id'];
  if (id is! int || id <= 0) {
    throw const FormatException('Invalid banner id');
  }
  final slug = _string(json['restaurant_slug'], _slug);
  if (slug.length > 80) {
    throw const FormatException('Invalid banner slug');
  }
  final rawItem = json['item_id'];
  final itemId = rawItem == null ? null : _string(rawItem, _uuid).toLowerCase();
  return PromotionBanner(
    id: id,
    title: _string(json['title']),
    imageUrl: _httpsUrl(json['image_url']),
    restaurantId: _string(json['restaurant_id'], _uuid).toLowerCase(),
    restaurantSlug: slug,
    itemId: itemId,
  );
}

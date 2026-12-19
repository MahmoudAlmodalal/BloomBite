import 'dart:async';

import 'package:flutter/foundation.dart';

import '../catalog/catalog_repository.dart';
import '../delivery/destination.dart';
import '../discovery/discovery_repository.dart';
import '../identity/customer_session.dart';

enum FavoriteWriteResult { ok, unauthenticated, failed }

@immutable
class FavoriteEntry {
  const FavoriteEntry({
    required this.targetType,
    required this.targetId,
    required this.available,
    required this.target,
    required this.createdAt,
  });

  final String targetType;
  final String targetId;
  final bool available;
  final DiscoveryTarget? target;
  final String createdAt;

  String get key => favoriteKey(targetType, targetId);
}

@immutable
class FavoriteFailure {
  const FavoriteFailure({
    required this.action,
    required this.targetType,
    required this.targetId,
    required this.code,
  });

  final String action;
  final String targetType;
  final String targetId;
  final String code;
}

final _uuidPattern = RegExp(
  r'^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$',
  caseSensitive: false,
);
final _slugPattern = RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$');
final _pricePattern = RegExp(r'^(0|[1-9][0-9]{0,9})\.[0-9]{2}$');
final _currencyPattern = RegExp(r'^[A-Z]{3}$');

String favoriteKey(String targetType, String targetId) =>
    '$targetType:${targetId.toLowerCase()}';

LocalizedText _localized(Object? value) {
  if (value is! Map<String, dynamic>) {
    throw const FormatException('Invalid localized text');
  }
  final ar = value['ar'];
  final en = value['en'];
  if (ar is! String ||
      ar.trim().isEmpty ||
      en is! String ||
      en.trim().isEmpty) {
    throw const FormatException('Invalid localized text');
  }
  return LocalizedText(ar: ar, en: en);
}

String? _mediaUrl(Object? value) {
  if (value == null) return null;
  if (value is! String) throw const FormatException('Invalid media URL');
  final uri = Uri.tryParse(value);
  if (uri == null || uri.scheme != 'https' || uri.host.isEmpty) {
    throw const FormatException('Invalid media URL');
  }
  return value;
}

String _slug(Object? value) {
  if (value is! String ||
      value.isEmpty ||
      value.length > 80 ||
      !_slugPattern.hasMatch(value)) {
    throw const FormatException('Invalid slug');
  }
  return value;
}

String _uuid(Object? value) {
  if (value is! String || !_uuidPattern.hasMatch(value)) {
    throw const FormatException('Invalid UUID');
  }
  return value.toLowerCase();
}

DiscoveryTarget _decodeTarget(
  Object? raw,
  String expectedType,
  String expectedId,
) {
  if (raw is! Map<String, dynamic>) {
    throw const FormatException('Invalid target');
  }
  final type = raw['type'];
  final id = _uuid(raw['id']);
  if (type != expectedType || id != expectedId) {
    throw const FormatException('Mismatched target key');
  }
  final availability = raw['availability'];
  if (availability is! Map<String, dynamic> ||
      availability['open'] is! bool ||
      availability['paused'] is! bool) {
    throw const FormatException('Invalid availability');
  }
  if (expectedType == 'restaurant') {
    return DiscoveryRestaurant(
      id: id,
      slug: _slug(raw['slug']),
      name: _localized(raw['name']),
      description: _localized(raw['description']),
      imageUrl: _mediaUrl(raw['image_url']),
      open: availability['open'] as bool,
      paused: availability['paused'] as bool,
    );
  }
  final restaurant = raw['restaurant'];
  final price = raw['price'];
  if (restaurant is! Map<String, dynamic> ||
      price is! Map<String, dynamic> ||
      availability['in_stock'] is! bool) {
    throw const FormatException('Invalid product target');
  }
  final amount = price['amount'];
  final currency = price['currency'];
  if (amount is! String ||
      !_pricePattern.hasMatch(amount) ||
      currency is! String ||
      !_currencyPattern.hasMatch(currency)) {
    throw const FormatException('Invalid product price');
  }
  return DiscoveryProduct(
    id: id,
    restaurantId: _uuid(restaurant['id']),
    restaurantSlug: _slug(restaurant['slug']),
    restaurantName: _localized(restaurant['name']),
    name: _localized(raw['name']),
    description: _localized(raw['description']),
    imageUrl: _mediaUrl(raw['image_url']),
    price: Price(amount: amount, currency: currency),
    open: availability['open'] as bool,
    paused: availability['paused'] as bool,
    inStock: availability['in_stock'] as bool,
  );
}

List<FavoriteEntry> decodeFavorites(Map<String, dynamic> body) {
  final rawList = body['favorites'];
  if (rawList is! List) throw const FormatException('Invalid favorites list');
  final seen = <String>{};
  final entries = <FavoriteEntry>[];
  for (final raw in rawList) {
    if (raw is! Map<String, dynamic>) {
      throw const FormatException('Invalid favorite entry');
    }
    final type = raw['target_type'];
    if (type != 'restaurant' && type != 'product') {
      throw const FormatException('Invalid target_type');
    }
    final id = _uuid(raw['target_id']);
    final available = raw['available'];
    final createdAt = raw['created_at'];
    if (available is! bool || createdAt is! String || createdAt.isEmpty) {
      throw const FormatException('Invalid favorite metadata');
    }
    final key = favoriteKey(type as String, id);
    if (!seen.add(key)) throw const FormatException('Duplicate favorite');
    if (!available) {
      if (raw['target'] != null) {
        throw const FormatException('Hidden entry must not expose target');
      }
      entries.add(
        FavoriteEntry(
          targetType: type,
          targetId: id,
          available: false,
          target: null,
          createdAt: createdAt,
        ),
      );
      continue;
    }
    entries.add(
      FavoriteEntry(
        targetType: type,
        targetId: id,
        available: true,
        target: _decodeTarget(raw['target'], type, id),
        createdAt: createdAt,
      ),
    );
  }
  return entries;
}

class FavoritesController extends ChangeNotifier {
  FavoritesController({required this.session}) {
    _lastUserId = session.hasCustomerAccess ? session.user?.id : null;
    session.addListener(_onSessionChanged);
  }

  final CustomerSession session;
  int? _lastUserId;
  int _generation = 0;

  List<FavoriteEntry> _items = const [];
  final Set<String> _busyKeys = {};
  Completer<void>? _writesDone;
  final Map<String, FavoriteFailure> _failures = {};
  bool _loading = false;
  bool _error = false;

  bool get authenticated => session.hasCustomerAccess;
  bool get loading => _loading;
  bool get hasError => _error;
  List<FavoriteEntry> get items => List.unmodifiable(_items);

  bool isSaved(String targetType, String targetId) {
    final key = favoriteKey(targetType, targetId);
    return _items.any((entry) => entry.key == key);
  }

  bool isBusy(String targetType, String targetId) =>
      _busyKeys.contains(favoriteKey(targetType, targetId));

  FavoriteFailure? failureFor(String targetType, String targetId) =>
      _failures[favoriteKey(targetType, targetId)];

  void clearFailure(String targetType, String targetId) {
    if (_failures.remove(favoriteKey(targetType, targetId)) != null) {
      notifyListeners();
    }
  }

  void _clear() {
    _generation += 1;
    _writesDone?.complete();
    _writesDone = null;
    _items = const [];
    _busyKeys.clear();
    _failures.clear();
    _loading = false;
    _error = false;
    notifyListeners();
  }

  void _onSessionChanged() {
    final nextUserId = session.hasCustomerAccess ? session.user?.id : null;
    if (nextUserId != _lastUserId) {
      _lastUserId = nextUserId;
      _clear();
    }
  }

  Future<void> load({String? latitude, String? longitude}) async {
    final started = _generation;
    while (_writesDone != null) {
      await _writesDone!.future;
      if (started != _generation) return;
    }
    if (!session.hasCustomerAccess) {
      _clear();
      return;
    }
    if ((latitude == null) != (longitude == null)) {
      _error = true;
      notifyListeners();
      return;
    }
    String path = 'account/favorites';
    if (latitude != null) {
      if (coordinate(latitude, 90) == null ||
          coordinate(longitude!, 180) == null) {
        _error = true;
        notifyListeners();
        return;
      }
      final query = Uri(
        queryParameters: {
          'latitude': latitude.trim(),
          'longitude': longitude.trim(),
        },
      ).query;
      path = '$path?$query';
    }
    final generation = ++_generation;
    _busyKeys.clear();
    _loading = true;
    _error = false;
    notifyListeners();
    try {
      final response = await session.customerRequest(path);
      if (generation != _generation) return;
      _items = decodeFavorites(response);
      _failures.clear();
    } on AccountError catch (err) {
      if (generation != _generation) return;
      if (err.code == 'unauthorized' || err.code == 'stale') {
        _clear();
        return;
      }
      _error = true;
    } catch (_) {
      if (generation != _generation) return;
      _error = true;
    } finally {
      if (generation == _generation) {
        _loading = false;
        notifyListeners();
      }
    }
  }

  Future<FavoriteWriteResult> save(String targetType, String targetId) =>
      _mutate('save', targetType, targetId);

  Future<FavoriteWriteResult> remove(String targetType, String targetId) =>
      _mutate('remove', targetType, targetId);

  Future<FavoriteWriteResult> toggle(String targetType, String targetId) =>
      _mutate(
        isSaved(targetType, targetId) ? 'remove' : 'save',
        targetType,
        targetId,
      );

  Future<FavoriteWriteResult> _mutate(
    String action,
    String targetType,
    String targetId,
  ) async {
    if (!session.hasCustomerAccess) return FavoriteWriteResult.unauthenticated;
    final id = targetId.toLowerCase();
    final key = favoriteKey(targetType, id);
    if (_busyKeys.contains(key)) return FavoriteWriteResult.ok;

    final generation = _generation;
    _busyKeys.add(key);
    _writesDone ??= Completer<void>();
    _failures.remove(key);

    notifyListeners();

    try {
      final response = await session.customerRequest(
        'account/favorites',
        data: {'action': action, 'target_type': targetType, 'target_id': id},
      );
      if (generation != _generation) return FavoriteWriteResult.unauthenticated;
      final updated = decodeFavorites(response);
      _items = [
        ...updated.where((entry) => entry.key == key),
        ..._items.where((entry) => entry.key != key),
      ];
      return FavoriteWriteResult.ok;
    } on AccountError catch (err) {
      if (generation != _generation) return FavoriteWriteResult.unauthenticated;
      if (err.code == 'unauthorized' || err.code == 'stale') {
        _clear();
        return FavoriteWriteResult.unauthenticated;
      }
      _failures[key] = FavoriteFailure(
        action: action,
        targetType: targetType,
        targetId: id,
        code: err.code,
      );
      return FavoriteWriteResult.failed;
    } catch (_) {
      if (generation != _generation) return FavoriteWriteResult.unauthenticated;
      _failures[key] = FavoriteFailure(
        action: action,
        targetType: targetType,
        targetId: id,
        code: 'failed',
      );
      return FavoriteWriteResult.failed;
    } finally {
      if (generation == _generation) {
        _busyKeys.remove(key);
        if (_busyKeys.isEmpty) {
          _writesDone?.complete();
          _writesDone = null;
        }
        notifyListeners();
      }
    }
  }

  @override
  void dispose() {
    _generation++;
    _writesDone?.complete();
    _writesDone = null;
    session.removeListener(_onSessionChanged);
    super.dispose();
  }
}

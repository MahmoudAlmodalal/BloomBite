import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

import '../delivery/destination.dart';
import 'session_channel.dart'
    if (dart.library.js_interop) 'session_channel_web.dart'
    as channel;

class AccountError implements Exception {
  const AccountError(this.code, [this.details]);
  final String code;
  final AccountData? details;
}

typedef AccountData = Map<String, dynamic>;

@immutable
class CustomerAccount {
  CustomerAccount.fromJson(AccountData data)
    : id = data['id'] as int,
      email = data['email'] as String,
      name = data['name'] as String,
      phone = data['phone'] as String,
      hasPhoto = data['has_photo'] as bool,
      language = data['language'] as String,
      theme = data['theme'] as String,
      customer = (data['grants'] as List).cast<AccountData>().any(
        (grant) =>
            grant['id'] is int &&
            grant['id'] == data['grant_id'] &&
            grant['role'] == 'customer',
      ) {
    if (!const {'ar', 'en'}.contains(language) ||
        !const {'light', 'dark'}.contains(theme)) {
      throw const AccountError('invalid');
    }
  }

  final int id;
  final String email, name, phone, language, theme;
  final bool hasPhoto, customer;
}

/// Never persist profile data. Browser requests use same-origin HttpOnly cookies.
class CustomerSession extends ChangeNotifier {
  CustomerSession({
    http.Client? client,
    Stream<void>? changes,
    this.web = kIsWeb,
    this.driver = false,
    this.origin = const String.fromEnvironment(
      'ACCOUNT_API_BASE_URL',
      defaultValue: 'http://127.0.0.1:8000',
    ),
  }) : _client = client ?? http.Client() {
    if (web) {
      _changes = (changes ?? channel.changes()).listen((_) {
        // Discard private state before fetching the new cookie's identity.
        _clear();
        restore();
      });
    }
  }

  StreamSubscription<void>? _changes;
  final http.Client _client;
  final String origin;
  final bool web;
  static const _storage = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );
  final bool driver;
  String get _key => driver ? 'bloombite.driver' : 'bloombite.account';
  int? _driverGrant;
  String? _token;
  CustomerAccount? _user;
  CustomerAccount? get user => _user;
  bool _closureConfirmed = false;
  bool get closureConfirmed => _closureConfirmed;
  bool get hasCustomerAccess => _user?.customer ?? false;
  final destination = ValueNotifier<DeliveryDestination?>(null);

  int _generation = 0;

  Uri _url(String path) {
    final base = web ? Uri.base : Uri.parse(origin);
    if (!web &&
        base.scheme != 'https' &&
        !(kDebugMode &&
            base.scheme == 'http' &&
            ['localhost', '127.0.0.1', '10.0.2.2'].contains(base.host))) {
      throw const AccountError('origin');
    }
    return base.resolve('/api/v1/$path');
  }

  Uri paymentUri(String path) {
    if (!RegExp(
      r'^/api/v1/payments/simulator/[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$',
    ).hasMatch(path)) {
      throw const AccountError('invalid_payment_url');
    }
    return _url('').resolve(path);
  }

  void _check(int generation) {
    if (generation != _generation) throw const AccountError('stale');
  }

  Future<http.Response> _request(
    String path, {
    bool delete = false,
    AccountData? data,
    http.MultipartFile? photo,
  }) async {
    final generation = _generation;
    final uri = _url(path);
    final http.BaseRequest request;
    if (photo != null) {
      request = http.MultipartRequest('POST', uri)
        ..fields.addAll(data!.cast<String, String>())
        ..files.add(photo);
    } else if (data != null) {
      request = http.Request('POST', uri)
        ..headers['Content-Type'] = 'application/json'
        ..body = jsonEncode(data);
    } else {
      request = http.Request(delete ? 'DELETE' : 'GET', uri);
    }
    if (web && _user != null) {
      request.headers['X-Identity-ID'] = _user!.id.toString();
    }
    if (web && (data != null || delete)) {
      final csrf = await _json('auth/csrf');
      _check(generation);
      request.headers['X-CSRFToken'] = csrf['csrfToken'] as String;
    } else if (!web) {
      request.headers['X-BloomBite-Native'] = '1';
      if (_token != null) request.headers['Authorization'] = 'Bearer $_token';
    }
    final response = await _client
        .send(request)
        .then(http.Response.fromStream)
        .timeout(const Duration(seconds: 20));
    _check(generation);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      if ((response.statusCode == 401 || response.statusCode == 403) &&
          (_user != null || _token != null)) {
        await _clear();
      }
      if (response.statusCode == 429) throw const AccountError('throttled');
      final details =
          jsonDecode(utf8.decode(response.bodyBytes)) as AccountData;
      final error = details['error'];
      throw AccountError(error is String ? error : 'invalid', details);
    }
    return response;
  }

  Future<AccountData> _json(
    String path, {
    AccountData? data,
    http.MultipartFile? photo,
  }) async {
    final response = await _request(path, data: data, photo: photo);
    return jsonDecode(utf8.decode(response.bodyBytes)) as AccountData;
  }

  Future<AccountData> customerRequest(String path, {AccountData? data}) async {
    if (!hasCustomerAccess) throw const AccountError('unauthorized');
    return _json(path, data: data);
  }

  Future<void> removePaymentMethod(String id) async {
    if (!hasCustomerAccess) throw const AccountError('unauthorized');
    await _request(
      'account/payment-methods/${Uri.encodeComponent(id)}',
      delete: true,
    );
  }

  Future<void> respondToOffer(String offerId, {required bool accept}) async {
    final grant = _driverGrant;
    if (grant == null) throw const AccountError('unauthorized');
    await _json(
      'delivery/offers',
      data: {
        'grant_id': grant,
        'offer_id': offerId,
        'action': accept ? 'accept' : 'decline',
      },
    );
  }

  Future<List<AccountData>> driverAlerts({String? locale}) async {
    final grant = _driverGrant;
    if (!driver || grant == null) throw const AccountError('unauthorized');
    final query = Uri(
      queryParameters: {
        'grant_id': '$grant',
        if (locale == 'en' || locale == 'ar') 'locale': locale!,
      },
    ).query;
    final result = await _json('delivery/alerts?$query');
    if (_driverGrant != grant) throw const AccountError('stale');
    final raw = result['alerts'];
    if (raw is! List) throw const AccountError('invalid');
    return raw.cast<AccountData>();
  }

  Future<AccountData> openDriverAlert(String offerId, {String? locale}) async {
    final grant = _driverGrant;
    if (!driver || grant == null) throw const AccountError('unauthorized');
    final query = Uri(
      queryParameters: {
        'grant_id': '$grant',
        'offer_id': offerId,
        if (locale == 'en' || locale == 'ar') 'locale': locale!,
      },
    ).query;
    final result = await _json('delivery/alerts/open?$query');
    if (_driverGrant != grant) throw const AccountError('stale');
    return result;
  }

  Future<void> shareDriverLocation({
    required String offerId,
    required int attempt,
    required double latitude,
    required double longitude,
    required DateTime recordedAt,
  }) async {
    final grant = _driverGrant;
    if (grant == null) throw const AccountError('unauthorized');
    await _json(
      'delivery/location',
      data: {
        'grant_id': grant,
        'offer_id': offerId,
        'attempt': attempt,
        'latitude': latitude,
        'longitude': longitude,
        'recorded_at': recordedAt.toUtc().toIso8601String(),
      },
    );
  }

  Future<void> confirmPickup(String offerId, String code) async {
    final grant = _driverGrant;
    if (grant == null) throw const AccountError('unauthorized');
    await _json(
      'delivery/pickup',
      data: {'grant_id': grant, 'offer_id': offerId, 'code': code},
    );
  }

  Future<void> confirmDelivery(
    String offerId,
    String code,
    String? cash,
  ) async {
    final grant = _driverGrant;
    if (grant == null) throw const AccountError('unauthorized');
    final result = await _submitHandoff('delivery/complete', {
      'grant_id': grant,
      'offer_id': offerId,
      'code': code,
      'cash_collected': ?cash,
    });
    if (result['status'] != 'delivered') throw const AccountError('stale');
  }

  Future<void> reportDelivery({
    required String offerId,
    required int attempt,
    required String reason,
    required String details,
    String? cashOffered,
  }) async {
    final grant = _driverGrant;
    if (grant == null) throw const AccountError('unauthorized');
    final result = await _submitHandoff('delivery/cases', {
      'grant_id': grant,
      'offer_id': offerId,
      'attempt': attempt,
      'reason': reason,
      'details': details,
      'cash_offered': ?cashOffered,
    });
    if (result['case_id'] is! String) throw const AccountError('stale');
  }

  Future<AccountData> _submitHandoff(String path, AccountData data) async {
    final generation = _generation;
    AccountData result;
    try {
      result = await _json(path, data: data);
    } catch (error) {
      // Replay once if the server may have committed before the response was lost.
      if (error is! http.ClientException && error is! TimeoutException) rethrow;
      _check(generation);
      result = await _json(path, data: data);
    }
    if (_driverGrant != data['grant_id']) throw const AccountError('stale');
    return result;
  }

  Future<AccountData> driverAvailability({
    bool? available,
    String? historyDate,
  }) async {
    final grant = _driverGrant;
    if (grant == null) throw const AccountError('unauthorized');
    final query = Uri(
      queryParameters: {
        'grant_id': '$grant',
        'history_date': ?historyDate,
      },
    ).query;
    final result = available == null
        ? await _json('delivery/driver?$query')
        : await _json(
            'delivery/driver',
            data: {'grant_id': grant, 'available': available},
          );
    if (_driverGrant != grant || result['grant_id'] != grant) {
      throw const AccountError('stale');
    }
    return result;
  }

  Future<List<AccountData>> searchAddress(String query) async {
    final result = await _json('delivery/search', data: {'query': query});
    return (result['results'] as List).cast<AccountData>();
  }

  Future<DeliveryDestination> confirmDestination(
    Map<String, String> fields,
  ) async {
    final generation = _generation;
    final response = await _json('delivery/confirm', data: fields);
    _check(generation);
    final confirmed = DeliveryDestination.fromJson(
      response['destination'] as AccountData,
    );
    if (!mapEquals({
      ...fields,
      'confirmation': confirmed.confirmation,
    }, confirmed.toJson())) {
      throw const AccountError('invalid_destination');
    }
    return confirmed;
  }

  Future<AccountData> coverage(
    String restaurantId,
    DeliveryDestination point,
  ) async {
    if (point.id == null) {
      return _json(
        'delivery/coverage',
        data: {'restaurant_id': restaurantId, 'destination': point.toJson()},
      );
    }
    try {
      return await _json(
        'account/coverage',
        data: {
          'restaurant_id': restaurantId,
          'address_id': point.id,
          'revision': point.revision,
        },
      );
    } on AccountError catch (error) {
      if (error.code == 'address_not_found' &&
          identical(destination.value, point)) {
        _removedAddressIds.add(point.id!);
        destination.value = null;
      }
      rethrow;
    }
  }

  int _bookRequest = 0;
  // A late address list must not restart coverage for an already deleted ID.
  final _removedAddressIds = <int>{};

  Future<void> ensureDestination() async {
    if (hasCustomerAccess && destination.value == null) await addresses();
  }

  Future<List<DeliveryDestination>> addresses({AccountData? change}) async {
    if (!hasCustomerAccess) throw const AccountError('unauthorized');
    final generation = _generation;
    final request = ++_bookRequest;
    final response = await _json('account/addresses', data: change);
    _check(generation);
    if (request != _bookRequest || !hasCustomerAccess) {
      throw const AccountError('stale');
    }
    final rows = (response['addresses'] as List)
        .cast<AccountData>()
        .map(DeliveryDestination.fromJson)
        .where((row) => !_removedAddressIds.contains(row.id))
        .toList();
    if (rows.any((row) => row.id == null)) throw const AccountError('invalid');
    final current = destination.value;
    if (current == null || current.id != null) {
      final next =
          rows.where((row) => row.id == current?.id).firstOrNull ??
          rows.where((row) => row.isDefault).firstOrNull;
      if (current?.id != next?.id ||
          current?.revision != next?.revision ||
          current?.isDefault != next?.isDefault) {
        destination.value = next;
      }
    }
    return rows;
  }

  Future<void> challenge(String action, Map<String, String> fields) async {
    await _json('auth/$action', data: fields);
  }

  Future<void> _apply(AccountData data, int generation) async {
    _check(generation);
    final account = CustomerAccount.fromJson(data);
    if (_user != null && _user!.id != account.id) {
      await _clear();
      throw const AccountError('stale');
    }
    if (_user?.id != account.id || hasCustomerAccess != account.customer) {
      _removedAddressIds.clear();
      destination.value = null;
    }
    if (driver) {
      final selected = data['grant_id'];
      if (selected is! int ||
          !(data['grants'] as List).cast<AccountData>().any(
            (grant) => grant['id'] == selected && grant['role'] == 'driver',
          )) {
        await _clear();
        throw const AccountError('driver_not_approved');
      }
      _driverGrant = selected;
    }
    _closureConfirmed = false;
    _user = account;
    notifyListeners();
  }

  Future<void> login(String email, String password) async {
    final generation = ++_generation;
    final data = await _json(
      web ? 'auth/login' : 'auth/native-login',
      data: {
        'email': email,
        'password': password,
        if (driver) 'workspace': 'driver',
      },
    );
    _check(generation);
    if (!web) {
      final token = data.remove('token') as String;
      await _storage.write(key: _key, value: token);
      _check(generation);
      _token = token;
    }
    await _apply(data, generation);
    if (web) channel.publish();
  }

  Future<void> restore() async {
    final generation = _generation;
    try {
      if (!web && _token == null) {
        final token = await _storage.read(key: _key);
        _check(generation);
        if (token == null) return;
        _token = token;
      }
      await _apply(await _json('auth/session'), generation);
    } catch (_) {
      // A failed check must never expose stale private state.
      if (generation == _generation && _user != null) await _clear();
    }
  }

  Future<void> save(
    Map<String, String> fields, {
    http.MultipartFile? photo,
  }) async {
    final generation = _generation;
    await _apply(
      await _json('account/profile', data: fields, photo: photo),
      generation,
    );
  }

  Future<Uint8List> photo() async =>
      (await _request('account/photo')).bodyBytes;

  Future<void> changeEmail(String email, String password) async {
    await _json('account/email', data: {'email': email, 'password': password});
  }

  Future<void> verifyEmail(String email, String code) async {
    final generation = _generation;
    await _apply(
      await _json('account/email/verify', data: {'email': email, 'code': code}),
      generation,
    );
  }

  Future<void> close(String password) async {
    final result = await _json('account/close', data: {'password': password});
    if (result['ok'] != true) throw const AccountError('invalid');
    await _clear(closureConfirmed: true);
    if (web) channel.publish();
  }

  Future<void> logout() async {
    _generation++;
    await _json('auth/logout', data: {});
    await _clear();
    if (web) channel.publish();
  }

  Future<void> _clear({bool closureConfirmed = false}) async {
    _generation++;
    _closureConfirmed = closureConfirmed;
    _driverGrant = null;
    _user = null;
    _token = null;
    _removedAddressIds.clear();
    destination.value = null;
    final deletion = web ? null : _storage.delete(key: _key);
    notifyListeners();
    await deletion;
  }

  @override
  void dispose() {
    _changes?.cancel();
    _generation++;
    destination.dispose();
    _client.close();
    super.dispose();
  }
}

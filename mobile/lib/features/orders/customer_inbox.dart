import 'package:material_ui/material_ui.dart';

import '../identity/customer_session.dart';

enum InboxFilter {
  all('all'),
  unread('unread');

  const InboxFilter(this.queryValue);
  final String queryValue;
}

@immutable
class InboxEntry {
  const InboxEntry({
    required this.id,
    required this.kind,
    required this.message,
    required this.orderId,
    required this.caseReference,
    required this.read,
    required this.createdAt,
  });

  factory InboxEntry.fromJson(AccountData json) {
    final rawId = json['id'];
    final rawKind = json['kind'];
    final rawMessage = json['message'];
    final rawOrderId = json['order_id'];
    final rawCaseRef = json['case_reference'];
    final rawRead = json['read'];
    final rawCreatedAt = json['created_at'];

    if (rawId is! String || rawId.trim().isEmpty) {
      throw const FormatException('Invalid inbox entry id');
    }
    if (rawKind is! String || rawKind.trim().isEmpty) {
      throw const FormatException('Invalid inbox entry kind');
    }
    if (rawMessage is! String) {
      throw const FormatException('Invalid inbox entry message');
    }
    if (rawOrderId != null && rawOrderId is! String) {
      throw const FormatException('Invalid inbox entry order_id');
    }
    if (rawCaseRef != null && rawCaseRef is! String) {
      throw const FormatException('Invalid inbox entry case_reference');
    }
    if (rawRead is! bool) {
      throw const FormatException('Invalid inbox entry read flag');
    }
    if (rawCreatedAt is! String || rawCreatedAt.trim().isEmpty) {
      throw const FormatException('Invalid inbox entry created_at');
    }

    final trimmedOrderId = (rawOrderId as String?)?.trim();
    final trimmedCaseRef = (rawCaseRef as String?)?.trim();

    return InboxEntry(
      id: rawId.trim(),
      kind: rawKind.trim(),
      message: rawMessage,
      orderId: trimmedOrderId == null || trimmedOrderId.isEmpty
          ? null
          : trimmedOrderId,
      caseReference: trimmedCaseRef == null || trimmedCaseRef.isEmpty
          ? null
          : trimmedCaseRef,
      read: rawRead,
      createdAt: rawCreatedAt.trim(),
    );
  }

  final String id;
  final String kind;
  final String message;
  final String? orderId;
  final String? caseReference;
  final bool read;
  final String createdAt;

  DateTime? get createdAtTime => DateTime.tryParse(createdAt);

  InboxEntry copyWith({bool? read}) => InboxEntry(
    id: id,
    kind: kind,
    message: message,
    orderId: orderId,
    caseReference: caseReference,
    read: read ?? this.read,
    createdAt: createdAt,
  );
}

List<InboxEntry> decodeInboxEntries(AccountData json) {
  final rawEntries = json['entries'];
  if (rawEntries is! List) {
    throw const FormatException('Invalid inbox entries list');
  }
  final deduped = <InboxEntry>[];
  final indexById = <String, int>{};
  for (final raw in rawEntries) {
    if (raw is! Map<String, dynamic>) {
      throw const FormatException('Invalid inbox entry');
    }
    final entry = InboxEntry.fromJson(raw);
    final existingIndex = indexById[entry.id];
    if (existingIndex != null) {
      final existing = deduped[existingIndex];
      if (!existing.read && entry.read) {
        deduped[existingIndex] = existing.copyWith(read: true);
      }
      continue;
    }
    indexById[entry.id] = deduped.length;
    deduped.add(entry);
  }
  return List.unmodifiable(deduped);
}

const _deniedCodes = <String>{'unauthorized', 'forbidden', 'stale'};

String _normalizeLocale(String locale) => locale == 'en' ? 'en' : 'ar';

class CustomerInboxController extends ChangeNotifier {
  CustomerInboxController({
    required this.session,
    InboxFilter initialFilter = InboxFilter.all,
    String initialLocale = 'ar',
  }) : _filter = initialFilter,
       _locale = _normalizeLocale(initialLocale) {
    _ownerId = session.hasCustomerAccess ? session.user?.id : null;
    session.addListener(_onSessionChanged);
  }

  final CustomerSession session;
  int? _ownerId;
  int _sessionGeneration = 0;
  int _requestId = 0;
  InboxFilter _filter;
  String _locale;
  List<InboxEntry> _entries = const [];
  final Set<String> _markingIds = <String>{};
  bool _loading = false;
  AccountError? _error;
  AccountError? _markReadError;
  String? _markReadErrorId;

  bool get authenticated => session.hasCustomerAccess;
  InboxFilter get filter => _filter;
  String get locale => _locale;
  List<InboxEntry> get entries => _entries;
  bool get loading => _loading;
  AccountError? get error => _error;
  AccountError? get markReadError => _markReadError;
  String? get markReadErrorId => _markReadErrorId;
  bool isMarking(String id) => _markingIds.contains(id);

  void _clear({required bool unauthorized}) {
    _sessionGeneration++;
    _requestId++;
    _entries = const [];
    _markingIds.clear();
    _loading = false;
    _markReadError = null;
    _markReadErrorId = null;
    _error = unauthorized ? const AccountError('unauthorized') : null;
    notifyListeners();
  }

  void _onSessionChanged() {
    final nextOwner = session.hasCustomerAccess ? session.user?.id : null;
    if (nextOwner == _ownerId) return;
    _ownerId = nextOwner;
    if (nextOwner == null) {
      _clear(unauthorized: true);
      return;
    }
    _clear(unauthorized: false);
    load();
  }

  Future<void> load({String? locale, InboxFilter? filter}) async {
    final nextLocale = locale == null ? _locale : _normalizeLocale(locale);
    final nextFilter = filter ?? _filter;
    final viewChanged = nextLocale != _locale || nextFilter != _filter;
    _locale = nextLocale;
    _filter = nextFilter;

    if (!session.hasCustomerAccess) {
      _ownerId = null;
      _clear(unauthorized: true);
      return;
    }

    final ownerId = session.user?.id;
    _ownerId = ownerId;
    final sessionGeneration = _sessionGeneration;
    final requestId = ++_requestId;

    if (viewChanged) {
      _entries = const [];
      _markReadError = null;
      _markReadErrorId = null;
    }
    _loading = true;
    _error = null;
    notifyListeners();

    final query = Uri(
      queryParameters: {'locale': _locale, 'filter': _filter.queryValue},
    ).query;
    try {
      final response = await session.customerRequest('account/inbox?$query');
      if (requestId != _requestId ||
          sessionGeneration != _sessionGeneration ||
          ownerId != _ownerId) {
        return;
      }
      _entries = decodeInboxEntries(response);
      _error = null;
    } on AccountError catch (err) {
      if (requestId != _requestId ||
          sessionGeneration != _sessionGeneration ||
          ownerId != _ownerId) {
        return;
      }
      if (_deniedCodes.contains(err.code)) {
        _entries = const [];
        _error = err;
      } else {
        _error = err;
      }
    } on FormatException {
      if (requestId != _requestId ||
          sessionGeneration != _sessionGeneration ||
          ownerId != _ownerId) {
        return;
      }
      _error = const AccountError('invalid');
    } catch (_) {
      if (requestId != _requestId ||
          sessionGeneration != _sessionGeneration ||
          ownerId != _ownerId) {
        return;
      }
      _error = const AccountError('network');
    } finally {
      if (requestId == _requestId &&
          sessionGeneration == _sessionGeneration &&
          ownerId == _ownerId) {
        _loading = false;
        notifyListeners();
      }
    }
  }

  Future<void> setFilter(InboxFilter filter) async {
    if (filter == _filter) return;
    await load(filter: filter);
  }

  Future<void> setLocale(String locale) async {
    final normalized = _normalizeLocale(locale);
    if (normalized == _locale) return;
    await load(locale: normalized);
  }

  Future<bool> markRead(String id) async {
    if (!session.hasCustomerAccess) {
      _ownerId = null;
      _clear(unauthorized: true);
      return false;
    }
    final index = _entries.indexWhere((entry) => entry.id == id);
    if (index == -1 || _entries[index].read || _markingIds.contains(id)) {
      return false;
    }

    final ownerId = session.user?.id;
    _ownerId = ownerId;
    final sessionGeneration = _sessionGeneration;
    _markingIds.add(id);
    if (_markReadErrorId == id) {
      _markReadError = null;
      _markReadErrorId = null;
    }
    notifyListeners();

    try {
      final result = await session.customerRequest(
        'account/inbox/read',
        data: {'id': id},
      );
      if (sessionGeneration != _sessionGeneration || ownerId != _ownerId) {
        return false;
      }
      final nested = result['entry'];
      final confirmedFalse =
          result['read'] == false ||
          (nested is Map && nested['read'] == false);
      if (confirmedFalse) {
        _markReadError = const AccountError('not_confirmed');
        _markReadErrorId = id;
        return false;
      }
      // Cancel older in-flight loads so pre-read responses cannot revert confirmed state.
      _requestId++;
      _loading = false;
      if (_filter == InboxFilter.unread) {
        _entries = List.unmodifiable(
          _entries.where((entry) => entry.id != id),
        );
      } else {
        _entries = List.unmodifiable([
          for (final entry in _entries)
            entry.id == id ? entry.copyWith(read: true) : entry,
        ]);
      }
      if (_markReadErrorId == id) {
        _markReadError = null;
        _markReadErrorId = null;
      }
      return true;
    } on AccountError catch (err) {
      if (sessionGeneration != _sessionGeneration || ownerId != _ownerId) {
        return false;
      }
      if (_deniedCodes.contains(err.code)) {
        _ownerId = null;
        _clear(unauthorized: true);
        _error = err;
        notifyListeners();
        return false;
      }
      _markReadError = err;
      _markReadErrorId = id;
      return false;
    } catch (_) {
      if (sessionGeneration != _sessionGeneration || ownerId != _ownerId) {
        return false;
      }
      _markReadError = const AccountError('network');
      _markReadErrorId = id;
      return false;
    } finally {
      if (sessionGeneration == _sessionGeneration && ownerId == _ownerId) {
        _markingIds.remove(id);
        notifyListeners();
      }
    }
  }

  @override
  void dispose() {
    _sessionGeneration++;
    _requestId++;
    session.removeListener(_onSessionChanged);
    super.dispose();
  }
}

String inboxKindLabel(
  String kind,
  bool isRtl, {
  String? orderId,
  String? caseReference,
}) => switch (kind) {
  'order_accepted' || 'accepted' =>
    isRtl ? 'تم قبول الطلب' : 'Order accepted',
  'order_rejected' || 'rejected' =>
    isRtl ? 'تم رفض الطلب' : 'Order declined',
  'order_picked_up' || 'picked_up' =>
    isRtl ? 'تم استلام الطلب' : 'Order picked up',
  'order_delivered' || 'delivered' =>
    isRtl ? 'تم توصيل الطلب' : 'Order delivered',
  'refund_confirmed' || 'refund_completed' || 'refunded' =>
    isRtl ? 'تم تأكيد الاسترداد' : 'Refund confirmed',
  'refund_partially_confirmed' ||
  'partial_refund_confirmed' ||
  'partially_refunded' =>
    isRtl ? 'تم تأكيد استرداد جزئي' : 'Partial refund confirmed',
  'refund_requested' || 'refund_pending' =>
    isRtl ? 'طلب استرداد قيد الانتظار' : 'Refund request pending',
  'refund_failed' => isRtl ? 'تعذّر الاسترداد' : 'Refund failed',
  'cancellation_requested' =>
    isRtl ? 'تم طلب الإلغاء' : 'Cancellation requested',
  'order_cancelled' || 'cancelled' =>
    isRtl ? 'تم إلغاء الطلب' : 'Order cancelled',
  'order_expired' || 'expired' =>
    isRtl ? 'انتهت صلاحية الطلب' : 'Order expired',
  'delivery_failed' || 'failed' =>
    isRtl ? 'تعذّر التوصيل' : 'Delivery failed',
  'delivery_review' =>
    isRtl ? 'التوصيل قيد المراجعة' : 'Delivery under review',
  'case_update' => isRtl ? 'تحديث الدعم' : 'Support update',
  _ when orderId != null => isRtl ? 'تحديث الطلب' : 'Order update',
  _ when caseReference != null => isRtl ? 'تحديث الدعم' : 'Support update',
  _ => isRtl ? 'تحديث الحساب' : 'Account update',
};

IconData inboxKindIcon(String kind) => switch (kind) {
  'order_accepted' || 'accepted' => Icons.check_circle_outline,
  'order_rejected' ||
  'rejected' ||
  'order_cancelled' ||
  'cancelled' ||
  'order_expired' ||
  'expired' => Icons.cancel_outlined,
  'order_picked_up' || 'picked_up' => Icons.delivery_dining_outlined,
  'order_delivered' || 'delivered' => Icons.inventory_2_outlined,
  'refund_confirmed' ||
  'refund_completed' ||
  'refunded' ||
  'refund_partially_confirmed' ||
  'partial_refund_confirmed' ||
  'partially_refunded' => Icons.payments_outlined,
  'refund_requested' ||
  'refund_pending' ||
  'cancellation_requested' ||
  'delivery_review' => Icons.hourglass_bottom_outlined,
  'refund_failed' || 'delivery_failed' || 'failed' => Icons.error_outline,
  _ => Icons.notifications_outlined,
};

sealed class CustomerDeepLink {
  const CustomerDeepLink();
}

class InboxDeepLink extends CustomerDeepLink {
  const InboxDeepLink({this.initialFilter = InboxFilter.all});
  final InboxFilter initialFilter;
}

class OrdersListDeepLink extends CustomerDeepLink {
  const OrdersListDeepLink();
}

class OrderDetailDeepLink extends CustomerDeepLink {
  const OrderDetailDeepLink(this.orderId);
  final String orderId;
}

class InvalidOrderDeepLink extends CustomerDeepLink {
  const InvalidOrderDeepLink();
}

CustomerDeepLink? parseCustomerDeepLink(String? name) {
  final uri = Uri.tryParse(name ?? '');
  if (uri == null) return null;
  var segments = uri.pathSegments.where((s) => s.isNotEmpty).toList();
  if (segments.isEmpty) return null;
  if (segments.length >= 2 &&
      segments.first == 'en' &&
      const {'orders', 'notifications', 'inbox'}.contains(segments[1])) {
    segments = segments.sublist(1);
  }
  if ((segments.length == 1 &&
          const {'inbox', 'notifications'}.contains(segments.first)) ||
      (segments.length == 2 &&
          segments[0] == 'account' &&
          segments[1] == 'inbox')) {
    final filter = uri.queryParameters['filter'];
    return InboxDeepLink(
      initialFilter: filter == 'unread'
          ? InboxFilter.unread
          : InboxFilter.all,
    );
  }
  if (segments.first == 'orders') {
    if (segments.length == 1) {
      final hasQueryId =
          uri.queryParameters.containsKey('id') ||
          uri.queryParameters.containsKey('order_id');
      if (!hasQueryId) return const OrdersListDeepLink();
      final queryId =
          (uri.queryParameters['id'] ?? uri.queryParameters['order_id'] ?? '')
              .trim();
      return queryId.isEmpty
          ? const InvalidOrderDeepLink()
          : OrderDetailDeepLink(queryId);
    }
    if (segments.length == 2) {
      final orderId = segments[1].trim();
      return orderId.isEmpty
          ? const InvalidOrderDeepLink()
          : OrderDetailDeepLink(orderId);
    }
    return const InvalidOrderDeepLink();
  }
  return null;
}

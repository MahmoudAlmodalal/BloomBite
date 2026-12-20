import 'dart:math';

import '../identity/customer_session.dart';

class SavedPaymentMethod {
  const SavedPaymentMethod(this.id, this.mask);

  final String id;
  final String mask;

  static Future<List<SavedPaymentMethod>?> load(CustomerSession session) async {
    final data = await session.customerRequest('account/payment-methods');
    if (data['supported'] != true) return null;
    return [
      for (final method in (data['methods'] as List).whereType<AccountData>())
        SavedPaymentMethod(
          method['id'] as String,
          method['masked_reference'] as String,
        ),
    ];
  }
}

class LiveOrderEvent {
  const LiveOrderEvent({
    required this.id,
    required this.eventType,
    required this.fromStatus,
    required this.toStatus,
    required this.actorRole,
    required this.reason,
    required this.createdAt,
  });

  factory LiveOrderEvent.fromJson(AccountData json) => LiveOrderEvent(
    id: (json['id'] as int?) ?? 0,
    eventType: (json['event_type'] as String?) ?? '',
    fromStatus: (json['from_status'] as String?) ?? '',
    toStatus: (json['to_status'] as String?) ?? '',
    actorRole: (json['actor_role'] as String?) ?? '',
    reason: (json['reason'] as String?) ?? '',
    createdAt: DateTime.tryParse((json['created_at'] as String?) ?? ''),
  );

  final int id;
  final String eventType;
  final String fromStatus;
  final String toStatus;
  final String actorRole;
  final String reason;
  final DateTime? createdAt;

  String label(bool isRtl) => switch (eventType) {
    'picked_up' => liveDeliveryStatusLabel('picked_up', isRtl),
    'cancellation_requested' =>
      isRtl ? 'طُلب الإلغاء' : 'Cancellation requested',
    _ => liveOrderStatusLabel(toStatus, isRtl),
  };
}

class LiveOrderLine {
  const LiveOrderLine({
    required this.itemId,
    required this.name,
    required this.choiceNames,
    required this.quantity,
    required this.amount,
    required this.currency,
  });

  factory LiveOrderLine.fromJson(AccountData json, String fallbackCurrency) {
    final rawName = json['name'];
    final name = rawName is Map
        ? rawName.map((k, v) => MapEntry(k.toString(), v.toString()))
        : <String, String>{'en': '$rawName', 'ar': '$rawName'};
    final rawChoices = (json['choice_names'] as List?) ?? const [];
    final choiceNames = rawChoices
        .map(
          (entry) => entry is Map
              ? entry.map((k, v) => MapEntry(k.toString(), v.toString()))
              : <String, String>{'en': '$entry', 'ar': '$entry'},
        )
        .toList(growable: false);
    return LiveOrderLine(
      itemId: (json['item_id'] as String?) ?? '',
      name: name,
      choiceNames: choiceNames,
      quantity: (json['quantity'] as int?) ?? 1,
      amount: (json['amount'] as String?) ?? '0.00',
      currency: (json['currency'] as String?) ?? fallbackCurrency,
    );
  }

  final String itemId;
  final Map<String, String> name;
  final List<Map<String, String>> choiceNames;
  final int quantity;
  final String amount;
  final String currency;

  String localizedName(bool isRtl) {
    final preferred = isRtl ? name['ar'] : name['en'];
    final fallback = isRtl ? name['en'] : name['ar'];
    if (preferred != null && preferred.isNotEmpty) return preferred;
    return fallback ?? '';
  }

  List<String> localizedChoices(bool isRtl) => choiceNames
      .map((entry) {
        final preferred = isRtl ? entry['ar'] : entry['en'];
        final fallback = isRtl ? entry['en'] : entry['ar'];
        if (preferred != null && preferred.isNotEmpty) return preferred;
        return fallback ?? '';
      })
      .where((value) => value.isNotEmpty)
      .toList(growable: false);
}

class PaymentReturn {
  PaymentReturn.fromJson(AccountData data)
    : cash = data['kind'] == 'cash',
      status = data['status'] as String,
      amount = data['amount'] as String,
      currency = data['currency'] as String;

  final bool cash;
  final String status;
  final String amount;
  final String currency;
}

typedef DriverLocation = ({num latitude, num longitude, DateTime recordedAt});

DriverLocation? _driverLocation(AccountData json) {
  if (json['order_status'] != 'out_for_delivery' ||
      json['delivery_status'] != 'picked_up') {
    return null;
  }
  if (json['driver_location'] case {
    'latitude': final num lat,
    'longitude': final num lon,
    'recorded_at': final String timestamp,
  }) {
    final time = DateTime.tryParse(timestamp);
    if (time != null && time.isUtc && lat.abs() <= 90 && lon.abs() <= 180) {
      return (latitude: lat, longitude: lon, recordedAt: time);
    }
  }
  return null;
}

class LiveOrder {
  const LiveOrder({
    required this.id,
    required this.reference,
    required this.restaurantId,
    required this.restaurantName,
    required this.restaurantSlug,
    required this.paymentMethod,
    required this.orderStatus,
    required this.deliveryStatus,
    this.deliveryCode,
    this.driverLocation,
    this.approvedCash,
    required this.paymentStatus,
    this.paymentUrl,
    this.paymentMethods = const [],
    this.returns = const [],
    required this.notes,
    required this.lines,
    required this.destinationName,
    required this.destinationAddress,
    required this.destinationInstructions,
    required this.fulfillmentMode,
    required this.subtotal,
    required this.fee,
    required this.discount,
    this.promotionCode,
    required this.total,
    required this.minimumSubtotal,
    required this.currency,
    required this.prepTimeMinutes,
    required this.declineReason,
    required this.cancellationReason,
    this.cancellationRequestedAt,
    this.cancellationRequestReason = '',
    required this.acceptanceDeadlineAt,
    required this.createdAt,
    required this.timeline,
    required this.replayed,
  });

  factory LiveOrder.fromJson(AccountData json) {
    final currency = (json['currency'] as String?) ?? 'ILS';
    final rawRestName = json['restaurant_name'];
    final restName = rawRestName is Map
        ? rawRestName.map((k, v) => MapEntry(k.toString(), v.toString()))
        : <String, String>{};
    final rawDest = json['destination'];
    final dest = rawDest is Map ? rawDest : const {};
    final rawLines = (json['lines'] as List?) ?? const [];
    final rawTimeline = (json['timeline'] as List?) ?? const [];
    final seen = <int>{};

    return LiveOrder(
      id: (json['id'] as String?) ?? '',
      reference: (json['reference'] as String?) ?? '',
      restaurantId: (json['restaurant_id'] as String?) ?? '',
      restaurantName: restName,
      restaurantSlug: (json['restaurant_slug'] as String?) ?? '',
      paymentMethod: (json['payment_method'] as String?) ?? 'cash_on_delivery',
      orderStatus: (json['order_status'] as String?) ?? '',
      approvedCash: json['approved_cash'] as String?,
      deliveryCode: json['delivery_code'] as String?,
      driverLocation: _driverLocation(json),
      deliveryStatus: (json['delivery_status'] as String?) ?? '',
      paymentStatus: (json['payment_status'] as String?) ?? '',
      paymentUrl: json['payment_url'] as String?,
      paymentMethods: (json['payment_methods'] as List? ?? [])
          .whereType<String>()
          .toList(),
      returns: (json['returns'] as List? ?? [])
          .whereType<AccountData>()
          .map(PaymentReturn.fromJson)
          .toList(),
      notes: (json['notes'] as String?) ?? '',
      lines: rawLines
          .whereType<Map<String, dynamic>>()
          .map((line) => LiveOrderLine.fromJson(line, currency))
          .toList(growable: false),
      destinationName: (dest['name'] as String?) ?? '',
      destinationAddress: (dest['address'] as String?) ?? '',
      destinationInstructions: (dest['instructions'] as String?) ?? '',
      fulfillmentMode: (json['fulfillment_mode'] as String?) ?? 'merchant',
      subtotal: (json['subtotal'] as String?) ?? '0.00',
      fee: (json['fee'] as String?) ?? '0.00',
      discount: (json['discount'] as String?) ?? '0.00',
      promotionCode: switch (json['promotion_code']) {
        final String code when code.isNotEmpty => code,
        _ => null,
      },
      total: (json['total'] as String?) ?? '0.00',
      minimumSubtotal: (json['minimum_subtotal'] as String?) ?? '0.00',
      currency: currency,
      prepTimeMinutes: json['prep_time_minutes'] as int?,
      declineReason: (json['decline_reason'] as String?) ?? '',
      cancellationReason: (json['cancellation_reason'] as String?) ?? '',
      cancellationRequestedAt: DateTime.tryParse(
        (json['cancellation_requested_at'] as String?) ?? '',
      ),
      cancellationRequestReason:
          (json['cancellation_request_reason'] as String?) ?? '',
      acceptanceDeadlineAt: DateTime.tryParse(
        (json['acceptance_deadline_at'] as String?) ?? '',
      ),
      createdAt: DateTime.tryParse((json['created_at'] as String?) ?? ''),
      timeline: rawTimeline
          .whereType<Map<String, dynamic>>()
          .map(LiveOrderEvent.fromJson)
          .where(
            (event) =>
                event.fromStatus != event.toStatus ||
                event.eventType == 'cancellation_requested',
          )
          .where((event) => event.id == 0 || seen.add(event.id))
          .toList(growable: false),
      replayed: json['replayed'] == true,
    );
  }

  final String id;
  final String reference;
  final String restaurantId;
  final Map<String, String> restaurantName;
  final String restaurantSlug;
  final String paymentMethod;
  final String orderStatus;
  final String deliveryStatus;
  final String? deliveryCode;
  final DriverLocation? driverLocation;
  final String? approvedCash;
  final String paymentStatus;
  final String? paymentUrl;
  final List<String> paymentMethods;
  final List<PaymentReturn> returns;
  final String notes;
  final List<LiveOrderLine> lines;
  final String destinationName;
  final String destinationAddress;
  final String destinationInstructions;
  final String fulfillmentMode;
  final String subtotal;
  final String fee;
  final String discount;
  final String? promotionCode;
  final String total;
  final String minimumSubtotal;
  final String currency;
  final int? prepTimeMinutes;
  final String declineReason;
  final String cancellationReason;
  final DateTime? cancellationRequestedAt;
  final String cancellationRequestReason;
  final DateTime? acceptanceDeadlineAt;
  final DateTime? createdAt;
  final List<LiveOrderEvent> timeline;
  final bool replayed;

  bool get isTerminal => const {
    'failed',
    'delivered',
    'rejected',
    'cancelled',
    'expired',
  }.contains(orderStatus);

  String localizedRestaurantName(bool isRtl) {
    final preferred = isRtl ? restaurantName['ar'] : restaurantName['en'];
    final fallback = isRtl ? restaurantName['en'] : restaurantName['ar'];
    if (preferred != null && preferred.isNotEmpty) return preferred;
    if (fallback != null && fallback.isNotEmpty) return fallback;
    return restaurantSlug;
  }
}

class LiveOrdersRepository {
  LiveOrdersRepository(this.session);

  final CustomerSession session;
  final Map<String, String> _submissionKeys = <String, String>{};
  static final Random _random = Random.secure();

  String submissionKeyForQuote(String quoteId) {
    return _submissionKeys.putIfAbsent(quoteId, () {
      final bytes = List<int>.generate(16, (_) => _random.nextInt(256));
      final hex = bytes
          .map((value) => value.toRadixString(16).padLeft(2, '0'))
          .join();
      return 'ord_$hex';
    });
  }

  void clearSubmissionKey(String quoteId) {
    _submissionKeys.remove(quoteId);
  }

  Future<LiveOrder> placeOrder({
    required String quoteId,
    required String paymentMethod,
    required String submissionKey,
    bool saveMethod = false,
    String? savedMethodId,
    String notes = '',
  }) async {
    final data = await session.customerRequest(
      'account/orders',
      data: {
        'quote_id': quoteId,
        'payment_method': paymentMethod,
        'submission_key': submissionKey,
        if (saveMethod) 'save_method': true,
        'saved_method_id': ?savedMethodId,
        'notes': notes,
      },
    );
    return LiveOrder.fromJson(data);
  }

  Future<LiveOrder> checkPayment(String id, {String? method}) async {
    final data = await session.customerRequest(
      'account/orders/${Uri.encodeComponent(id)}/payment',
      data: {
        if (method != null) ...{
          'payment_method': method,
          'submission_key': submissionKeyForQuote(id),
        },
      },
    );
    clearSubmissionKey(id);
    return LiveOrder.fromJson(data['order'] as AccountData);
  }

  Future<List<LiveOrder>> listOrders({String scope = 'all'}) async {
    final encodedScope = Uri.encodeQueryComponent(scope);
    final data = await session.customerRequest(
      'account/orders?scope=$encodedScope',
    );
    final rawOrders = (data['orders'] as List?) ?? const [];
    return rawOrders
        .whereType<Map<String, dynamic>>()
        .map(LiveOrder.fromJson)
        .toList(growable: false);
  }

  Future<LiveOrder> getOrder(String orderId) async {
    final encodedId = Uri.encodeComponent(orderId);
    final data = await session.customerRequest('account/orders/$encodedId');
    return LiveOrder.fromJson(data);
  }
}

String liveOrderStatusLabel(String status, bool isRtl) => switch (status) {
  'awaiting_payment' => isRtl ? 'بانتظار الدفع' : 'Awaiting payment',
  'awaiting_acceptance' =>
    isRtl ? 'بانتظار قبول المطعم' : 'Awaiting restaurant acceptance',
  'accepted' => isRtl ? 'تم القبول' : 'Accepted',
  'preparing' => isRtl ? 'قيد التحضير' : 'Preparing',
  'ready' => isRtl ? 'جاهز للاستلام' : 'Ready for pickup',
  'delivery_review' => isRtl ? 'التوصيل قيد المراجعة' : 'Delivery under review',
  'out_for_delivery' => isRtl ? 'في طريقه إليك' : 'Out for delivery',
  'failed' => isRtl ? 'تعذر التوصيل' : 'Delivery failed',
  'delivered' => isRtl ? 'تم التوصيل' : 'Delivered',
  'rejected' => isRtl ? 'مرفوض من المطعم' : 'Declined by restaurant',
  'cancelled' => isRtl ? 'ملغي' : 'Cancelled',
  'expired' => isRtl ? 'منتهي الصلاحية' : 'Expired',
  _ => status,
};

String liveDeliveryStatusLabel(String status, bool isRtl) => switch (status) {
  'pending' => isRtl ? 'التوصيل قيد الانتظار' : 'Delivery pending',
  'assigned' => isRtl ? 'تم تعيين سائق' : 'Driver assigned',
  'picked_up' => isRtl ? 'تم الاستلام' : 'Picked up',
  'failed' => isRtl ? 'تعذر التوصيل' : 'Delivery failed',
  'delivered' => isRtl ? 'تم التسليم' : 'Delivered',
  'cancelled' => isRtl ? 'ملغي' : 'Cancelled',
  _ => status,
};

String livePaymentStatusLabel(String status, bool isRtl) => switch (status) {
  'uncollected' => isRtl ? 'لم يُحصّل المبلغ' : 'Cash not collected',
  'cash_due' => isRtl ? 'نقدًا عند الاستلام' : 'Cash due on delivery',
  'pending_payment' => isRtl ? 'بانتظار إتمام الدفع' : 'Payment pending',
  'failed' => isRtl ? 'فشل الدفع' : 'Payment failed',
  'voided' => isRtl ? 'تم إلغاء عملية الدفع' : 'Payment voided',
  'partially_refunded' => isRtl ? 'مسترد جزئيًا' : 'Partially refunded',
  'paid' => isRtl ? 'مدفوع' : 'Paid',
  'refunded' => isRtl ? 'مسترد' : 'Refunded',
  _ => status,
};

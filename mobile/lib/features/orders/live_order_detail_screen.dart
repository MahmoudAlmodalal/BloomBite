import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../identity/customer_session.dart';
import 'live_orders.dart';
import 'order_cancel_controls.dart';
import 'order_reorder_button.dart';
import 'payment_controls.dart';
import 'payment_returns.dart';

class LiveOrderDetailScreen extends StatefulWidget {
  const LiveOrderDetailScreen({
    super.key,
    required this.session,
    required this.orderId,
    this.actionBuilder,
    this.onOpenCart,
    this.onOrders,
    this.onInbox,
  });

  final CustomerSession session;
  final String orderId;
  final Widget Function(LiveOrder order, VoidCallback refresh)? actionBuilder;
  final VoidCallback? onOpenCart;
  final VoidCallback? onOrders;
  final VoidCallback? onInbox;

  @override
  State<LiveOrderDetailScreen> createState() => _LiveOrderDetailScreenState();
}

class _LiveOrderDetailScreenState extends State<LiveOrderDetailScreen>
    with WidgetsBindingObserver {
  late final LiveOrdersRepository _repo = LiveOrdersRepository(widget.session);
  LiveOrder? _order;
  bool _loading = true;
  AccountError? _error;
  int _loadId = 0;
  Timer? _poll;
  Timer? _locationExpiry;
  DriverLocation? _position;
  bool _foreground = true;
  int? _ownerId;

  @override
  void initState() {
    super.initState();
    _ownerId = widget.session.hasCustomerAccess
        ? widget.session.user?.id
        : null;
    WidgetsBinding.instance.addObserver(this);
    widget.session.addListener(_sessionChanged);
    _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.session.removeListener(_sessionChanged);
    _poll?.cancel();
    _locationExpiry?.cancel();
    super.dispose();
  }

  void _sessionChanged() {
    final nextOwner = widget.session.hasCustomerAccess
        ? widget.session.user?.id
        : null;
    if (nextOwner == _ownerId) return;
    _ownerId = nextOwner;
    _poll?.cancel();
    _locationExpiry?.cancel();
    _position = null;
    setState(() => _order = null);
    _load();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    if (_foreground) {
      _load();
    } else {
      _poll?.cancel();
      _loadId++;
      setState(() => _order = null);
    }
  }

  void _confirmed(LiveOrder order) {
    _loadId++;
    _poll?.cancel();
    _locationExpiry?.cancel();
    _position = null;
    if (order.driverLocation case final position?) {
      final age = DateTime.now().difference(position.recordedAt);
      const lifetime = Duration(seconds: 60);
      if (!age.isNegative && age < lifetime) {
        _position = position;
        _locationExpiry = Timer(
          lifetime - age,
          () => setState(() => _position = null),
        );
      }
    }
    setState(() {
      _order = order;
      _loading = false;
      _error = null;
    });
    if (!order.isTerminal && _foreground) {
      _poll = Timer(const Duration(seconds: 15), _load);
    }
  }

  Future<void> _load() async {
    _poll?.cancel();
    final requestId = ++_loadId;
    if (!widget.session.hasCustomerAccess) {
      _ownerId = null;
      _locationExpiry?.cancel();
      _position = null;
      setState(() {
        _order = null;
        _loading = false;
        _error = const AccountError('unauthorized');
      });
      return;
    }
    final ownerId = widget.session.user?.id;
    _ownerId = ownerId;
    setState(() {
      _loading = true;
    });
    try {
      final order = await _repo.getOrder(widget.orderId);
      if (!mounted || requestId != _loadId || ownerId != _ownerId) return;
      _confirmed(order);
    } catch (err) {
      if (!mounted || requestId != _loadId || ownerId != _ownerId) return;
      final error = err is AccountError ? err : const AccountError('network');
      final denied = const {
        'unauthorized',
        'forbidden',
        'order_not_found',
        'stale',
      }.contains(error.code);
      if (denied) {
        _locationExpiry?.cancel();
        _position = null;
      }
      setState(() {
        if (denied) _order = null;
        _loading = false;
        _error = error;
      });
      if (!denied && _foreground && _order?.isTerminal != true) {
        _poll = Timer(const Duration(seconds: 15), _load);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final isRtl = Directionality.of(context) == TextDirection.rtl;

    return Scaffold(
      appBar: AppBar(
        title: Text(bbCopy(context, 'تفاصيل الطلب', 'Order details')),
        actions: [
          IconButton(
            tooltip: bbCopy(context, 'تحديث', 'Refresh'),
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: SafeArea(child: _buildBody(context, colors, isRtl)),
    );
  }

  Widget _buildBody(BuildContext context, BloomColors colors, bool isRtl) {
    if (_loading && _order == null) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_error != null && _order == null) {
      final code = _error!.code;
      final notFound = code == 'order_not_found';
      final forbidden = code == 'forbidden';
      final unauthorized = code == 'unauthorized';
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            spacing: 12,
            children: [
              Text(
                notFound
                    ? bbCopy(context, 'الطلب غير موجود', 'Order not found')
                    : forbidden
                    ? bbCopy(
                        context,
                        'لا يمكنك الوصول إلى هذا الطلب.',
                        'You do not have access to this order.',
                      )
                    : unauthorized
                    ? bbCopy(
                        context,
                        'سجّل الدخول لعرض تفاصيل الطلب.',
                        'Sign in to view this order.',
                      )
                    : bbCopy(
                        context,
                        'تعذّر تحميل تفاصيل الطلب',
                        'Could not load order details',
                      ),
                style: bbText(16, colors.text, weight: 700),
                textAlign: TextAlign.center,
              ),
              if (notFound || forbidden)
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  alignment: WrapAlignment.center,
                  children: [
                    if (widget.onOrders != null)
                      FilledButton.tonal(
                        onPressed: widget.onOrders,
                        child: Text(
                          bbCopy(context, 'عرض طلباتي', 'View my orders'),
                        ),
                      ),
                    if (widget.onInbox != null)
                      OutlinedButton(
                        onPressed: widget.onInbox,
                        child: Text(
                          bbCopy(context, 'فتح الصندوق', 'Open inbox'),
                        ),
                      ),
                  ],
                )
              else if (!unauthorized)
                FilledButton(
                  onPressed: _load,
                  child: Text(bbCopy(context, 'إعادة المحاولة', 'Retry')),
                ),
            ],
          ),
        ),
      );
    }

    final order = _order;
    if (order == null) {
      return const SizedBox.shrink();
    }

    final fulfillmentLabel = order.fulfillmentMode == 'platform'
        ? bbCopy(context, 'التوصيل عبر المنصة', 'Platform delivery')
        : bbCopy(context, 'التوصيل عبر المطعم', 'Merchant delivery');

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [
          Card.outlined(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 6,
                children: [
                  Text(
                    order.reference,
                    textDirection: TextDirection.ltr,
                    style: bbText(22, colors.brandText, weight: 800),
                  ),
                  Text(
                    order.localizedRestaurantName(isRtl),
                    style: bbText(17, colors.text, weight: 700),
                  ),
                  Text(fulfillmentLabel, style: bbText(14, colors.secondary)),
                  if (order.prepTimeMinutes != null)
                    Text(
                      bbCopy(
                        context,
                        'وقت التحضير المتوقع: ${order.prepTimeMinutes} دقيقة',
                        'Estimated prep time: ${order.prepTimeMinutes} min',
                      ),
                      style: bbText(14, colors.brandText, weight: 700),
                    ),
                ],
              ),
            ),
          ),
          Card.outlined(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 8,
                children: [
                  Text(
                    bbCopy(context, 'الحالة', 'Status'),
                    style: bbText(16, colors.text, weight: 800),
                  ),
                  if (_error != null)
                    Semantics(
                      liveRegion: true,
                      child: Text(
                        bbCopy(
                          context,
                          'نعرض آخر حالة مؤكدة',
                          'Showing last confirmed status',
                        ),
                      ),
                    ),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      _badge(
                        colors,
                        liveOrderStatusLabel(order.orderStatus, isRtl),
                      ),
                      _badge(
                        colors,
                        liveDeliveryStatusLabel(order.deliveryStatus, isRtl),
                      ),
                      _badge(
                        colors,
                        livePaymentStatusLabel(order.paymentStatus, isRtl),
                        highlight: order.paymentStatus == 'cash_due',
                      ),
                    ],
                  ),
                  if (order.returns.isNotEmpty) PaymentReturns(order.returns),
                  if (order.orderStatus == 'awaiting_payment' ||
                      order.paymentStatus == 'pending_payment')
                    PaymentControls(
                      session: widget.session,
                      order: order,
                      onUpdated: _confirmed,
                    ),
                  if (_position case final position? when _error == null) ...[
                    Text(
                      bbCopy(
                        context,
                        'موقع السائق · آخر تحديث',
                        'Driver location · Last updated',
                      ),
                    ),
                    Text(
                      '${position.latitude.toStringAsFixed(5)}, ${position.longitude.toStringAsFixed(5)} · ${position.recordedAt.toLocal().toIso8601String().substring(11, 19)}',
                      textDirection: TextDirection.ltr,
                    ),
                  ],
                  if (order.approvedCash case final amount?)
                    _amountRow(
                      bbCopy(
                        context,
                        'المبلغ النقدي المعتمد',
                        'Approved cash amount',
                      ),
                      '$amount ${order.currency}',
                      bbText(14, colors.text, weight: 700),
                    ),
                  if (order.deliveryCode case final code?
                      when _error == null) ...[
                    Text(bbCopy(context, 'رمز التسليم', 'Delivery code')),
                    Text(
                      code,
                      textDirection: TextDirection.ltr,
                      style: bbText(22, colors.brandText, weight: 800),
                    ),
                    Text(
                      bbCopy(
                        context,
                        'شارك الرمز مع السائق فقط عند استلام طلبك.',
                        'Share this code with the driver only when you receive your order.',
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (widget.actionBuilder != null)
            widget.actionBuilder!(order, _load)
          else ...[
            OrderCancelControls(
              order: order,
              session: widget.session,
              onUpdated: _confirmed,
              onConflict: _load,
              cancellationRequestedAt: order.cancellationRequestedAt,
              cancellationRequestReason: order.cancellationRequestReason,
            ),
            if (order.orderStatus != 'awaiting_payment')
              OrderReorderButton(
                session: widget.session,
                orderId: order.id,
                onOpenCart: widget.onOpenCart,
              ),
          ],
          Card.outlined(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: 8,
                children: [
                  Text(
                    bbCopy(context, 'تفاصيل الطلب', 'Receipt items'),
                    style: bbText(16, colors.text, weight: 800),
                  ),
                  const Divider(),
                  for (final line in order.lines)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        spacing: 2,
                        children: [
                          Text(
                            '${line.quantity} × ${line.localizedName(isRtl)}',
                            style: bbText(15, colors.text, weight: 700),
                          ),
                          if (line.localizedChoices(isRtl).isNotEmpty)
                            Text(
                              line.localizedChoices(isRtl).join(' · '),
                              style: bbText(13, colors.secondary),
                            ),
                          Text(
                            '${line.amount} ${line.currency}',
                            textDirection: TextDirection.ltr,
                            style: bbText(14, colors.brandText, weight: 700),
                          ),
                        ],
                      ),
                    ),
                  const Divider(),
                  _amountRow(
                    bbCopy(context, 'المجموع الفرعي', 'Subtotal'),
                    '${order.subtotal} ${order.currency}',
                    bbText(15, colors.text),
                  ),
                  _amountRow(
                    bbCopy(context, 'رسوم التوصيل', 'Delivery fee'),
                    '${order.fee} ${order.currency}',
                    bbText(15, colors.text),
                  ),
                  if (order.promotionCode case final code?)
                    _amountRow(
                      bbCopy(context, 'رمز العرض', 'Promotion code'),
                      code,
                      bbText(15, colors.brandText, weight: 700),
                    ),
                  _amountRow(
                    bbCopy(context, 'الخصم', 'Discount'),
                    '${order.discount} ${order.currency}',
                    bbText(15, colors.text),
                  ),
                  _amountRow(
                    bbCopy(context, 'الإجمالي', 'Total'),
                    '${order.total} ${order.currency}',
                    bbText(18, colors.text, weight: 800),
                  ),
                ],
              ),
            ),
          ),
          Card.outlined(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 6,
                children: [
                  Text(
                    bbCopy(context, 'تفاصيل التوصيل', 'Delivery details'),
                    style: bbText(16, colors.text, weight: 800),
                  ),
                  if (order.destinationName.isNotEmpty)
                    Text(
                      order.destinationName,
                      style: bbText(14, colors.text, weight: 700),
                    ),
                  if (order.destinationAddress.isNotEmpty)
                    Text(
                      order.destinationAddress,
                      style: bbText(14, colors.secondary),
                    ),
                  if (order.destinationInstructions.isNotEmpty)
                    Text(
                      order.destinationInstructions,
                      style: bbText(13, colors.muted),
                    ),
                  if (order.notes.isNotEmpty) ...[
                    const Divider(),
                    Text(
                      bbCopy(context, 'ملاحظات الطلب', 'Order notes'),
                      style: bbText(14, colors.text, weight: 700),
                    ),
                    Text(order.notes, style: bbText(14, colors.secondary)),
                  ],
                ],
              ),
            ),
          ),
          if (order.timeline.isNotEmpty)
            Card.outlined(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 10,
                  children: [
                    Text(
                      bbCopy(context, 'سجل الحالة', 'Timeline'),
                      style: bbText(16, colors.text, weight: 800),
                    ),
                    for (final event in order.timeline)
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        spacing: 2,
                        children: [
                          Text(
                            event.label(isRtl),
                            style: bbText(14, colors.text, weight: 700),
                          ),
                          if (event.reason.isNotEmpty)
                            Text(
                              event.reason,
                              style: bbText(13, colors.secondary),
                            ),
                          if (event.createdAt != null)
                            Text(
                              event.createdAt!.toIso8601String(),
                              textDirection: TextDirection.ltr,
                              style: bbText(12, colors.muted),
                            ),
                        ],
                      ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _badge(BloomColors colors, String label, {bool highlight = false}) =>
      Semantics(
        container: true,
        excludeSemantics: true,
        label: label,
        liveRegion: true,
        child: Chip(
          label: Text(
            label,
            style: bbText(
              13,
              highlight ? colors.brandText : colors.text,
              weight: highlight ? 800 : 600,
            ),
          ),
        ),
      );

  Widget _amountRow(String label, String amount, TextStyle style) => Wrap(
    alignment: WrapAlignment.spaceBetween,
    spacing: 8,
    children: [
      Text(label, style: style),
      Text(amount, textDirection: TextDirection.ltr, style: style),
    ],
  );
}

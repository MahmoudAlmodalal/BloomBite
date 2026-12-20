import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../identity/customer_session.dart';
import 'live_order_detail_screen.dart';
import 'live_orders.dart';
import 'order_reorder_button.dart';
import 'payment_returns.dart';

class LiveOrdersScreen extends StatefulWidget {
  const LiveOrdersScreen({
    super.key,
    required this.session,
    this.detailActionBuilder,
    this.onOpenCart,
  });

  final CustomerSession session;
  final Widget Function(LiveOrder order, VoidCallback refresh)?
  detailActionBuilder;
  final VoidCallback? onOpenCart;

  @override
  State<LiveOrdersScreen> createState() => _LiveOrdersScreenState();
}

class _LiveOrdersScreenState extends State<LiveOrdersScreen> {
  static const _scopes = ['all', 'current', 'past'];

  late final LiveOrdersRepository _repo = LiveOrdersRepository(widget.session);
  String _scope = 'all';
  List<LiveOrder> _orders = const [];
  bool _loading = false;
  AccountError? _error;
  int _loadId = 0;

  @override
  void initState() {
    super.initState();
    widget.session.addListener(_onSessionChange);
    _load();
  }

  @override
  void dispose() {
    widget.session.removeListener(_onSessionChange);
    super.dispose();
  }

  void _onSessionChange() {
    if (!mounted) return;
    if (!widget.session.hasCustomerAccess) {
      setState(() {
        _orders = const [];
        _loading = false;
        _error = const AccountError('unauthorized');
      });
    } else {
      _load();
    }
  }

  Future<void> _load() async {
    final requestId = ++_loadId;
    if (!widget.session.hasCustomerAccess) {
      setState(() {
        _orders = const [];
        _loading = false;
        _error = const AccountError('unauthorized');
      });
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final orders = await _repo.listOrders(scope: _scope);
      if (!mounted || requestId != _loadId) return;
      setState(() {
        _orders = orders;
        _loading = false;
        _error = null;
      });
    } on AccountError catch (err) {
      if (!mounted || requestId != _loadId) return;
      setState(() {
        _orders = const [];
        _loading = false;
        _error = err;
      });
    } catch (_) {
      if (!mounted || requestId != _loadId) return;
      setState(() {
        _orders = const [];
        _loading = false;
        _error = const AccountError('network');
      });
    }
  }

  void _selectScope(String scope) {
    if (_scope == scope) return;
    setState(() => _scope = scope);
    _load();
  }

  String _scopeLabel(BuildContext context, String scope) => switch (scope) {
    'current' => bbCopy(context, 'الحالية', 'Current'),
    'past' => bbCopy(context, 'السابقة', 'Past'),
    _ => bbCopy(context, 'الكل', 'All'),
  };

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final isRtl = Directionality.of(context) == TextDirection.rtl;

    return Scaffold(
      appBar: AppBar(
        title: Text(bbCopy(context, 'طلباتي', 'Orders')),
        actions: [
          IconButton(
            tooltip: bbCopy(context, 'تحديث', 'Refresh'),
            onPressed: _loading ? null : _load,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
              child: Row(
                spacing: 8,
                children: [
                  for (final scope in _scopes)
                    ChoiceChip(
                      label: Text(_scopeLabel(context, scope)),
                      selected: _scope == scope,
                      onSelected: (_) => _selectScope(scope),
                    ),
                ],
              ),
            ),
            Expanded(child: _buildBody(context, colors, isRtl)),
          ],
        ),
      ),
    );
  }

  Widget _buildBody(BuildContext context, BloomColors colors, bool isRtl) {
    if (_loading && _orders.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_error != null) {
      final unauthorized = _error!.code == 'unauthorized';
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            spacing: 12,
            children: [
              Text(
                unauthorized
                    ? bbCopy(
                        context,
                        'سجّل الدخول لعرض سجل طلباتك.',
                        'Sign in to view your order history.',
                      )
                    : bbCopy(
                        context,
                        'تعذّر تحميل الطلبات',
                        'Could not load orders',
                      ),
                style: bbText(16, colors.text, weight: 700),
                textAlign: TextAlign.center,
              ),
              if (!unauthorized)
                FilledButton(
                  onPressed: _load,
                  child: Text(bbCopy(context, 'إعادة المحاولة', 'Retry')),
                ),
            ],
          ),
        ),
      );
    }

    if (_orders.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            spacing: 8,
            children: [
              Text(
                bbCopy(context, 'لا توجد طلبات بعد', 'No orders yet'),
                style: bbText(17, colors.text, weight: 700),
              ),
              Text(
                _scope == 'current'
                    ? bbCopy(
                        context,
                        'لا توجد طلبات نشطة حاليًا.',
                        'You have no active orders right now.',
                      )
                    : _scope == 'past'
                    ? bbCopy(
                        context,
                        'لا توجد طلبات سابقة بعد.',
                        'You have no past orders yet.',
                      )
                    : bbCopy(
                        context,
                        'ستظهر طلباتك المباشرة هنا بمجرد إرسال أول طلب.',
                        'Your live orders will appear here after you place one.',
                      ),
                style: bbText(14, colors.secondary),
                textAlign: TextAlign.center,
              ),
            ],
          ),
        ),
      );
    }

    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: _orders.length,
      separatorBuilder: (_, _) => const SizedBox(height: 12),
      itemBuilder: (context, index) {
        final order = _orders[index];
        return _OrderSummaryCard(
          order: order,
          isRtl: isRtl,
          colors: colors,
          session: widget.session,
          onOpenCart: widget.onOpenCart,
          onTap: () async {
            await Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => LiveOrderDetailScreen(
                  session: widget.session,
                  orderId: order.id,
                  actionBuilder: widget.detailActionBuilder,
                  onOpenCart: widget.onOpenCart,
                ),
              ),
            );
            if (mounted) _load();
          },
        );
      },
    );
  }
}

class _OrderSummaryCard extends StatelessWidget {
  const _OrderSummaryCard({
    required this.order,
    required this.isRtl,
    required this.colors,
    required this.session,
    this.onOpenCart,
    required this.onTap,
  });

  final LiveOrder order;
  final bool isRtl;
  final BloomColors colors;
  final CustomerSession session;
  final VoidCallback? onOpenCart;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final itemCount = order.lines.fold<int>(
      0,
      (sum, line) => sum + line.quantity,
    );
    final summary = order.lines
        .map((line) => line.localizedName(isRtl))
        .where((name) => name.isNotEmpty)
        .join(', ');

    return Card.outlined(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 8,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 2,
                      children: [
                        Text(
                          order.reference,
                          textDirection: TextDirection.ltr,
                          style: bbText(16, colors.brandText, weight: 800),
                        ),
                        Text(
                          order.localizedRestaurantName(isRtl),
                          style: bbText(15, colors.text, weight: 700),
                        ),
                      ],
                    ),
                  ),
                  Text(
                    '${order.total} ${order.currency}',
                    textDirection: TextDirection.ltr,
                    style: bbText(16, colors.text, weight: 800),
                  ),
                ],
              ),
              if (summary.isNotEmpty)
                Text(
                  '$itemCount · $summary',
                  style: bbText(13, colors.secondary),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: [
                  Chip(
                    label: Text(
                      liveOrderStatusLabel(order.orderStatus, isRtl),
                      style: bbText(12, colors.text, weight: 700),
                    ),
                  ),
                  Chip(
                    label: Text(
                      liveDeliveryStatusLabel(order.deliveryStatus, isRtl),
                      style: bbText(12, colors.secondary, weight: 600),
                    ),
                  ),
                  Chip(
                    label: Text(
                      livePaymentStatusLabel(order.paymentStatus, isRtl),
                      style: bbText(
                        12,
                        order.paymentStatus == 'cash_due'
                            ? colors.brandText
                            : colors.secondary,
                        weight: 600,
                      ),
                    ),
                  ),
                ],
              ),
              if (order.returns.isNotEmpty) PaymentReturns(order.returns),
              if (order.orderStatus != 'awaiting_payment')
                OrderReorderButton(
                  session: session,
                  orderId: order.id,
                  onOpenCart: onOpenCart,
                  compact: true,
                ),
            ],
          ),
        ),
      ),
    );
  }
}

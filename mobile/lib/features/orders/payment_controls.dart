import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform, kIsWeb;
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../design/bloom_design.dart';
import '../identity/customer_session.dart';
import 'live_orders.dart';

Future<bool> supportsApplePay() async {
  if (kIsWeb || defaultTargetPlatform != TargetPlatform.iOS) return false;
  try {
    const channel = MethodChannel('bloombite/payments');
    return await channel.invokeMethod<bool>('canMakePayments') == true;
  } on MissingPluginException {
    return false;
  } on PlatformException {
    return false;
  }
}

class PaymentControls extends StatefulWidget {
  const PaymentControls({
    super.key,
    required this.session,
    required this.order,
    required this.onUpdated,
  });

  final CustomerSession session;
  final LiveOrder order;
  final ValueChanged<LiveOrder> onUpdated;

  @override
  State<PaymentControls> createState() => _PaymentControlsState();
}

class _PaymentControlsState extends State<PaymentControls>
    with WidgetsBindingObserver {
  bool _busy = false;
  bool _error = false;
  late final _applePay = supportsApplePay();
  late final _orders = LiveOrdersRepository(widget.session);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && !_busy) _check();
  }

  @override
  void didUpdateWidget(PaymentControls oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.order != widget.order) {
      _busy = false;
      _error = false;
    }
  }

  Future<void> _check({String? method}) async {
    if (_busy || (_error && method != null)) return;
    final previous = widget.order;
    setState(() {
      _busy = true;
      _error = false;
    });
    try {
      final order = await _orders.checkPayment(widget.order.id, method: method);
      if (mounted && previous == widget.order) widget.onUpdated(order);
    } catch (_) {
      if (mounted && previous == widget.order) {
        setState(() {
          _busy = false;
          _error = true;
        });
      }
    }
  }

  Future<void> _open(String path) async {
    try {
      final uri = widget.session.paymentUri(path);
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // The same attempt is still available after a browser launch failure.
    }
    if (mounted) setState(() => _error = true);
  }

  @override
  Widget build(BuildContext context) {
    final order = widget.order;
    Widget retry(String method, String text) => FilledButton(
      onPressed: _busy ? null : () => _check(method: method),
      child: Text(text),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (order.orderStatus == 'awaiting_payment' &&
            order.paymentStatus == 'pending_payment' &&
            order.paymentUrl != null)
          FilledButton(
            onPressed: _busy ? null : () => _open(order.paymentUrl!),
            child: Text(bbCopy(context, 'متابعة الدفع', 'Continue payment')),
          ),
        if (order.paymentStatus == 'failed' && !_error) ...[
          if (order.paymentMethods.contains('cash_on_delivery'))
            retry(
              'cash_on_delivery',
              bbCopy(context, 'الدفع نقدًا', 'Switch to cash'),
            ),
          if (order.paymentMethods.contains('electronic'))
            retry(
              'electronic',
              bbCopy(
                context,
                'إعادة الدفع الإلكتروني',
                'Retry electronic payment',
              ),
            ),
          if (order.paymentMethods.contains('apple_pay'))
            FutureBuilder<bool>(
              future: _applePay,
              builder: (_, result) => result.data == true
                  ? retry('apple_pay', 'Apple Pay')
                  : const SizedBox.shrink(),
            ),
        ],
        OutlinedButton(
          onPressed: _busy ? null : _check,
          child: Text(bbCopy(context, 'تحقق من الدفع', 'Check payment')),
        ),
        if (_error)
          Text(
            bbCopy(
              context,
              'تحقق من حالة الدفع مرة أخرى.',
              'Check payment status again.',
            ),
          ),
      ],
    );
  }
}

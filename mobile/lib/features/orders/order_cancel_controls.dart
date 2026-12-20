import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../identity/customer_session.dart';
import 'live_orders.dart';

const _postAcceptanceStatuses = <String>{
  'accepted',
  'preparing',
  'ready',
  'delivery_review',
  'out_for_delivery',
};

const _conflictCodes = <String>{
  'conflict',
  'invalid_transition',
  'order_expired',
  'cancellation_already_requested',
};

const _maxReasonLength = 500;

class OrderCancelControls extends StatefulWidget {
  const OrderCancelControls({
    super.key,
    required this.order,
    required this.session,
    required this.onUpdated,
    required this.onConflict,
    this.cancellationRequestedAt,
    this.cancellationRequestReason,
  });

  final LiveOrder order;
  final CustomerSession session;
  final ValueChanged<LiveOrder> onUpdated;
  final VoidCallback onConflict;
  final DateTime? cancellationRequestedAt;
  final String? cancellationRequestReason;

  @override
  State<OrderCancelControls> createState() => _OrderCancelControlsState();
}

class _OrderCancelControlsState extends State<OrderCancelControls> {
  final TextEditingController _reasonController = TextEditingController();
  bool _submitting = false;
  String? _errorMessage;

  @override
  void didUpdateWidget(covariant OrderCancelControls oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.order.id != widget.order.id) {
      _reasonController.clear();
      _errorMessage = null;
    }
  }

  @override
  void dispose() {
    _reasonController.dispose();
    super.dispose();
  }

  LiveOrderEvent? get _cancellationRequestEvent {
    for (final event in widget.order.timeline.reversed) {
      if (event.eventType == 'cancellation_requested') return event;
    }
    return null;
  }

  bool get _hasPendingRequest =>
      widget.cancellationRequestedAt != null || _cancellationRequestEvent != null;

  String get _pendingRequestReason {
    final explicit = widget.cancellationRequestReason?.trim() ?? '';
    if (explicit.isNotEmpty) return explicit;
    return _cancellationRequestEvent?.reason.trim() ?? '';
  }

  String _errorCopy(BuildContext context, AccountError err) {
    return switch (err.code) {
      'reason_required' => bbCopy(
        context,
        'يرجى إدخال سبب لطلب الإلغاء.',
        'Please enter a reason for your cancellation request.',
      ),
      'order_expired' => bbCopy(
        context,
        'انتهت مهلة قبول هذا الطلب. جارٍ تحديث الحالة.',
        'This order acceptance window has expired. Refreshing latest status.',
      ),
      'cancellation_already_requested' => bbCopy(
        context,
        'تم إرسال طلب إلغاء مسبقًا وهو قيد مراجعة فريق العمليات.',
        'A cancellation request is already under operations review.',
      ),
      'conflict' || 'invalid_transition' => bbCopy(
        context,
        'تم تحديث حالة هذا الطلب للتو. يرجى مراجعة أحدث حالة.',
        'This order was just updated. Please review its latest status.',
      ),
      'unauthorized' => bbCopy(
        context,
        'يرجى تسجيل الدخول مجددًا لإدارة هذا الطلب.',
        'Please sign in again to manage this order.',
      ),
      'order_not_found' => bbCopy(context, 'الطلب غير موجود.', 'Order not found.'),
      'invalid_payload' => bbCopy(
        context,
        'يرجى ألا يتجاوز السبب 500 حرف.',
        'Please keep the reason under 500 characters.',
      ),
      _ => bbCopy(
        context,
        'تعذر تحديث هذا الطلب حاليًا. يرجى المحاولة مرة أخرى.',
        'Could not update this order right now. Please try again.',
      ),
    };
  }

  Future<void> _submit({required bool directCancel}) async {
    final trimmed = _reasonController.text.trim();
    if (!directCancel && trimmed.isEmpty) {
      setState(() {
        _errorMessage = bbCopy(
          context,
          'يرجى إدخال سبب لطلب الإلغاء.',
          'Please enter a reason for your cancellation request.',
        );
      });
      return;
    }

    setState(() {
      _submitting = true;
      _errorMessage = null;
    });

    final encodedId = Uri.encodeComponent(widget.order.id);
    final path = directCancel
        ? 'account/orders/$encodedId/cancel'
        : 'account/orders/$encodedId/cancel-request';
    final payload = directCancel
        ? (trimmed.isNotEmpty ? <String, dynamic>{'reason': trimmed} : <String, dynamic>{})
        : <String, dynamic>{'reason': trimmed};

    try {
      final data = await widget.session.customerRequest(path, data: payload);
      if (!mounted) return;
      _reasonController.clear();
      setState(() => _submitting = false);
      widget.onUpdated(LiveOrder.fromJson(data));
    } on AccountError catch (err) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _errorMessage = _errorCopy(context, err);
      });
      if (_conflictCodes.contains(err.code)) {
        widget.onConflict();
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _errorMessage = bbCopy(
          context,
          'تعذر تحديث هذا الطلب حاليًا. يرجى المحاولة مرة أخرى.',
          'Could not update this order right now. Please try again.',
        );
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final status = widget.order.orderStatus;
    final canCancelDirectly = status == 'awaiting_acceptance' ||
        (status == 'awaiting_payment' &&
            widget.order.paymentMethod != 'cash_on_delivery');
    final isPostAcceptance = _postAcceptanceStatuses.contains(status);

    if (!canCancelDirectly && !isPostAcceptance) {
      return const SizedBox.shrink();
    }

    final colors = BloomColors.of(context);

    if (isPostAcceptance && _hasPendingRequest) {
      final pendingReason = _pendingRequestReason;
      return _CardFrame(
        colors: colors,
        children: [
          Text(
            bbCopy(context, 'تم إرسال طلب الإلغاء', 'Cancellation request submitted'),
            style: TextStyle(
              color: colors.text,
              fontSize: 16,
              fontWeight: FontWeight.w800,
            ),
          ),
          Text(
            bbCopy(
              context,
              'طلبك قيد مراجعة فريق العمليات. سيبقى طلبك ساريًا حتى يؤكد فريق العمليات القرار.',
              'Your request is under review by the operations team. Your order remains active until operations confirms the outcome.',
            ),
            style: TextStyle(color: colors.secondary, fontSize: 13),
          ),
          if (pendingReason.isNotEmpty)
            Text(
              '${bbCopy(context, 'السبب: ', 'Reason: ')}$pendingReason',
              style: TextStyle(color: colors.text, fontSize: 13),
            ),
        ],
      );
    }

    return _CardFrame(
      colors: colors,
      children: [
        Text(
          canCancelDirectly
              ? bbCopy(context, 'إلغاء الطلب', 'Cancel order')
              : bbCopy(context, 'طلب إلغاء', 'Request cancellation'),
          style: TextStyle(
            color: colors.text,
            fontSize: 16,
            fontWeight: FontWeight.w800,
          ),
        ),
        Text(
          canCancelDirectly
              ? bbCopy(
                  context,
                  'يمكنك إلغاء الطلب مباشرة قبل أن يقبله المطعم.',
                  'You can cancel directly before the restaurant accepts this order.',
                )
              : bbCopy(
                  context,
                  'قبل المطعم هذا الطلب بالفعل. سيُرسل سبب الإلغاء كطلب ليراجعه فريق العمليات.',
                  'The restaurant has already accepted this order. Submitting a reason sends a cancellation request for our operations team to review.',
                ),
          style: TextStyle(color: colors.secondary, fontSize: 13),
        ),
        TextField(
          controller: _reasonController,
          enabled: !_submitting,
          maxLength: _maxReasonLength,
          minLines: 2,
          maxLines: 3,
          onChanged: (_) {
            if (_errorMessage != null) {
              setState(() => _errorMessage = null);
            }
          },
          decoration: InputDecoration(
            labelText: canCancelDirectly
                ? bbCopy(context, 'السبب (اختياري)', 'Reason (optional)')
                : bbCopy(context, 'السبب (مطلوب)', 'Reason (required)'),
            hintText: canCancelDirectly
                ? bbCopy(context, 'أضف ملاحظة اختيارية…', 'Add an optional note…')
                : bbCopy(
                    context,
                    'أخبر فريق العمليات بسبب طلب الإلغاء…',
                    'Tell operations why you need to cancel…',
                  ),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
          ),
        ),
        if (_errorMessage != null)
          Text(
            _errorMessage!,
            style: const TextStyle(
              color: Color(0xFFDC2626),
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
        SizedBox(
          width: double.infinity,
          child: ElevatedButton(
            onPressed: _submitting ? null : () => _submit(directCancel: canCancelDirectly),
            style: ElevatedButton.styleFrom(
              backgroundColor: canCancelDirectly ? const Color(0xFFDC2626) : colors.brand,
              foregroundColor: Colors.white,
              minimumSize: const Size.fromHeight(44),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
            child: Text(
              _submitting
                  ? bbCopy(context, 'جارٍ الإرسال…', 'Submitting…')
                  : canCancelDirectly
                  ? bbCopy(context, 'إلغاء الطلب', 'Cancel order')
                  : bbCopy(context, 'طلب إلغاء', 'Request cancellation'),
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
          ),
        ),
      ],
    );
  }
}

class _CardFrame extends StatelessWidget {
  const _CardFrame({required this.colors, required this.children});

  final BloomColors colors;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.card,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: colors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 10,
        children: children,
      ),
    );
  }
}

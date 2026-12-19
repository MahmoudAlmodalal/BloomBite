import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../identity/customer_session.dart';
import 'live_orders.dart';

class LiveReceiptScreen extends StatelessWidget {
  const LiveReceiptScreen({
    super.key,
    required this.order,
    required this.session,
  });

  final LiveOrder order;
  final CustomerSession session;

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final isRtl = Directionality.of(context) == TextDirection.rtl;
    final restaurantTitle = order.localizedRestaurantName(isRtl);
    final fulfillmentLabel = order.fulfillmentMode == 'platform'
        ? bbCopy(context, 'التوصيل عبر المنصة', 'Platform delivery')
        : bbCopy(context, 'التوصيل عبر المطعم', 'Merchant delivery');

    return Scaffold(
      appBar: AppBar(
        title: Text(bbCopy(context, 'إيصال الطلب', 'Order receipt')),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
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
                        restaurantTitle,
                        style: bbText(17, colors.text, weight: 700),
                      ),
                      Text(
                        fulfillmentLabel,
                        style: bbText(14, colors.secondary),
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
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          _statusBadge(
                            colors,
                            _orderStatusLabel(context, order.orderStatus),
                          ),
                          _statusBadge(
                            colors,
                            _deliveryStatusLabel(context, order.deliveryStatus),
                          ),
                          _statusBadge(
                            colors,
                            _paymentStatusLabel(context, order.paymentStatus),
                            highlight: order.paymentStatus == 'cash_due',
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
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
                                style: bbText(
                                  14,
                                  colors.brandText,
                                  weight: 700,
                                ),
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
              FilledButton(
                onPressed: () => Navigator.of(context).maybePop(),
                child: Text(bbCopy(context, 'تم', 'Done')),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _statusBadge(
    BloomColors colors,
    String label, {
    bool highlight = false,
  }) => Chip(
    label: Text(
      label,
      style: bbText(
        13,
        highlight ? colors.brandText : colors.text,
        weight: highlight ? 800 : 600,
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

  String _orderStatusLabel(BuildContext context, String status) =>
      switch (status) {
        'awaiting_payment' => bbCopy(
          context,
          'بانتظار الدفع',
          'Awaiting payment',
        ),
        'awaiting_acceptance' => bbCopy(
          context,
          'بانتظار قبول المطعم',
          'Awaiting restaurant acceptance',
        ),
        'accepted' => bbCopy(context, 'تم القبول', 'Accepted'),
        'preparing' => bbCopy(context, 'قيد التحضير', 'Preparing'),
        'ready' => bbCopy(context, 'جاهز للاستلام', 'Ready for pickup'),
        'out_for_delivery' => bbCopy(
          context,
          'في طريقه إليك',
          'Out for delivery',
        ),
        'delivered' => bbCopy(context, 'تم التوصيل', 'Delivered'),
        'rejected' => bbCopy(
          context,
          'مرفوض من المطعم',
          'Declined by restaurant',
        ),
        'cancelled' => bbCopy(context, 'ملغي', 'Cancelled'),
        'expired' => bbCopy(context, 'منتهي الصلاحية', 'Expired'),
        _ => status,
      };

  String _deliveryStatusLabel(BuildContext context, String status) =>
      switch (status) {
        'pending' => bbCopy(
          context,
          'التوصيل قيد الانتظار',
          'Delivery pending',
        ),
        'assigned' => bbCopy(context, 'تم تعيين سائق', 'Driver assigned'),
        'picked_up' => bbCopy(context, 'تم الاستلام', 'Picked up'),
        'delivered' => bbCopy(context, 'تم التسليم', 'Delivered'),
        'cancelled' => bbCopy(context, 'ملغي', 'Cancelled'),
        _ => status,
      };

  String _paymentStatusLabel(BuildContext context, String status) =>
      switch (status) {
        'cash_due' => bbCopy(
          context,
          'نقدًا عند الاستلام',
          'Cash due on delivery',
        ),
        'pending_payment' => bbCopy(
          context,
          'بانتظار إتمام الدفع',
          'Payment pending',
        ),
        'paid' => bbCopy(context, 'مدفوع', 'Paid'),
        'refunded' => bbCopy(context, 'مسترد', 'Refunded'),
        _ => status,
      };
}

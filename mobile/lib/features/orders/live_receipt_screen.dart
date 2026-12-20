import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../identity/customer_session.dart';
import 'live_orders.dart';
import 'payment_controls.dart';
import 'payment_returns.dart';

class LiveReceiptScreen extends StatefulWidget {
  const LiveReceiptScreen({
    super.key,
    required this.order,
    required this.session,
  });

  final LiveOrder order;
  final CustomerSession session;

  @override
  State<LiveReceiptScreen> createState() => _LiveReceiptScreenState();
}

class _LiveReceiptScreenState extends State<LiveReceiptScreen> {
  late LiveOrder order = widget.order;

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
                            liveOrderStatusLabel(order.orderStatus, isRtl),
                          ),
                          _statusBadge(
                            colors,
                            liveDeliveryStatusLabel(
                              order.deliveryStatus,
                              isRtl,
                            ),
                          ),
                          _statusBadge(
                            colors,
                            livePaymentStatusLabel(order.paymentStatus, isRtl),
                            highlight: order.paymentStatus == 'cash_due',
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              if (order.returns.isNotEmpty) PaymentReturns(order.returns),
              if (order.orderStatus == 'awaiting_payment' ||
                  order.paymentStatus == 'pending_payment')
                PaymentControls(
                  session: widget.session,
                  order: order,
                  onUpdated: (value) => setState(() => order = value),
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
}

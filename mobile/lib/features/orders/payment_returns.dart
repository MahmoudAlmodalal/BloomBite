import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import 'live_orders.dart';

class PaymentReturns extends StatelessWidget {
  const PaymentReturns(this.items, {super.key});

  final List<PaymentReturn> items;

  @override
  Widget build(BuildContext context) {
    String label(PaymentReturn item) {
      final kind = item.cash
          ? bbCopy(context, 'تعويض نقدي', 'Cash reimbursement')
          : bbCopy(context, 'استرداد إلكتروني', 'Electronic refund');
      final status = switch (item.status) {
        'partial' => bbCopy(context, 'مسترد جزئيًا', 'Partially refunded'),
        'completed' => bbCopy(context, 'مكتمل', 'Completed'),
        'failed' => bbCopy(context, 'فشل', 'Failed'),
        _ => bbCopy(context, 'قيد الانتظار', 'Pending'),
      };
      return '$kind · $status · ${item.amount} ${item.currency}';
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 6,
      children: [
        for (final item in items) Text(label(item)),
        if (items.any((item) => item.status == 'failed'))
          Text(
            bbCopy(
              context,
              'تواصل مع الدعم باستخدام رقم الطلب.',
              'Contact support with your order reference.',
            ),
          ),
      ],
    );
  }
}

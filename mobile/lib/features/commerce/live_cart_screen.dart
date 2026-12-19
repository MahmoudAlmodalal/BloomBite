import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../catalog/catalog_menu.dart';
import '../identity/customer_screen.dart';
import '../identity/customer_session.dart';
import 'live_cart.dart';

class LiveCartScreen extends StatelessWidget {
  const LiveCartScreen({super.key, required this.cart, required this.session});
  final LiveCart cart;
  final CustomerSession? session;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(bbCopy(context, 'السلة', 'Cart'))),
    body: SafeArea(
      child: ListenableBuilder(
        listenable: cart,
        builder: (context, _) {
          final lines = cart.lines;
          final p = BloomColors.of(context);
          return ListView(
            padding: const EdgeInsets.all(20),
            children: [
              if (lines.isEmpty) ...[
                Text(
                  bbCopy(context, 'السلة فارغة', 'Your cart is empty'),
                  style: bbText(20, p.text, weight: 700),
                ),
                FilledButton(
                  onPressed: () =>
                      Navigator.popUntil(context, (r) => r.isFirst),
                  child: Text(
                    bbCopy(context, 'تصفح المطاعم', 'Browse restaurants'),
                  ),
                ),
              ] else ...[
                for (final line in lines)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        spacing: 8,
                        children: [
                          Text(
                            '${line.quantity} × ${line.name.inContext(context)}',
                            style: bbText(18, p.text, weight: 700),
                          ),
                          if (line.choiceNames.isNotEmpty)
                            Text(
                              line.choiceNames
                                  .map((name) => name.inContext(context))
                                  .join(' · '),
                            ),
                          Text(
                            line.price.formatCents(line.price.cents),
                            textDirection: TextDirection.ltr,
                            style: bbText(16, p.brandText, weight: 700),
                          ),
                        ],
                      ),
                    ),
                  ),
                const Divider(),
                Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  children: [
                    Text(
                      bbCopy(context, 'المجموع الفرعي', 'Subtotal'),
                      style: bbText(18, p.text, weight: 700),
                    ),
                    Text(
                      lines.first.price.formatCents(cart.subtotal),
                      textDirection: TextDirection.ltr,
                      style: bbText(20, p.brandText, weight: 800),
                    ),
                  ],
                ),
                const SizedBox(height: 20),
                if (session?.hasCustomerAccess != true)
                  FilledButton(
                    onPressed: session == null
                        ? null
                        : () => Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => CustomerScreen(session: session!),
                            ),
                          ),
                    child: Text(
                      bbCopy(
                        context,
                        'سجّل الدخول للدفع',
                        'Sign in to checkout',
                      ),
                    ),
                  ),
              ],
            ],
          );
        },
      ),
    ),
  );
}

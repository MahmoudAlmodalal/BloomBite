import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';

class CheckoutResultScreen extends StatelessWidget {
  const CheckoutResultScreen({
    super.key,
    required this.preview,
    this.fromPayment = false,
  });

  final bool preview, fromPayment;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final nav = Navigator.of(context);
    return BloomPage(
      child: Column(
        children: [
          if (preview) const BloomPreviewStatus(),
          Expanded(
            child: LayoutBuilder(
              builder: (context, viewport) => SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: ConstrainedBox(
                  constraints: BoxConstraints(minHeight: viewport.maxHeight),
                  child: Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 500),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 20),
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            color: p.card,
                            border: Border.all(color: p.border),
                            borderRadius: BorderRadius.circular(28),
                            boxShadow: bbShadow,
                          ),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 20,
                              vertical: 28,
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Align(
                                  child: Container(
                                    width: 80,
                                    height: 80,
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      color: p.wash,
                                      shape: BoxShape.circle,
                                    ),
                                    child: BloomGlyph(
                                      'checkout-check',
                                      size: 34,
                                      color: p.brandText,
                                    ),
                                  ),
                                ),
                                const SizedBox(height: 20),
                                Semantics(
                                  header: true,
                                  child: Text(
                                    bbCopy(
                                      context,
                                      'اكتملت محاكاة الدفع',
                                      'Checkout simulation complete',
                                    ),
                                    textAlign: TextAlign.center,
                                    style: bbText(
                                      24,
                                      p.text,
                                      weight: 800,
                                      line: 30,
                                    ),
                                  ),
                                ),
                                const SizedBox(height: 10),
                                Text(
                                  bbCopy(
                                    context,
                                    'لم يُرسل أي طلب ولم يُخصم أي مبلغ.',
                                    'No order was placed and you weren’t charged.',
                                  ),
                                  textAlign: TextAlign.center,
                                  style: bbText(
                                    15,
                                    p.text,
                                    weight: 700,
                                    line: 22,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  bbCopy(
                                    context,
                                    'سلتك التجريبية لم تتغيّر.',
                                    'Your demo cart is unchanged.',
                                  ),
                                  textAlign: TextAlign.center,
                                  style: bbText(14, p.secondary, line: 20),
                                ),
                                const SizedBox(height: 24),
                                BloomAction(
                                  color: p.dark
                                      ? const Color(0xFFC71009)
                                      : p.brand,
                                  onTap: () =>
                                      nav.popUntil((route) => route.isFirst),
                                  child: Padding(
                                    padding: const EdgeInsets.all(14),
                                    child: Text(
                                      bbCopy(
                                        context,
                                        'العودة للرئيسية',
                                        'Back to home',
                                      ),
                                      textAlign: TextAlign.center,
                                      style: bbText(
                                        15,
                                        Colors.white,
                                        weight: 700,
                                        line: 22,
                                      ),
                                    ),
                                  ),
                                ),
                                if (fromPayment) ...[
                                  const SizedBox(height: 10),
                                  BloomAction(
                                    border: p.border,
                                    onTap: nav.maybePop,
                                    child: Padding(
                                      padding: const EdgeInsets.all(12),
                                      child: Text(
                                        bbCopy(
                                          context,
                                          'العودة للدفع',
                                          'Back to payment',
                                        ),
                                        textAlign: TextAlign.center,
                                        style: bbText(
                                          14,
                                          p.text,
                                          weight: 700,
                                          line: 20,
                                        ),
                                      ),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

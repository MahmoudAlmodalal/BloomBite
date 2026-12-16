import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import 'account_shell.dart';

const _visaEnding = '4821';

String _glyph(BuildContext context, String key) =>
    'payment-${bbCopy(context, 'ar', 'en')}-dark-$key';

class PaymentMethodsScreen extends StatelessWidget {
  const PaymentMethodsScreen({super.key, required this.preview});

  final bool preview;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final sample = bbCopy(context, 'بطاقة للمعاينة فقط', 'Sample card only');
    final open = bbCopy(
      context,
      'عرض نموذج بطاقة مخفية البيانات',
      'View masked card example',
    );
    return AccountShell(
      preview: preview,
      title: bbCopy(context, 'طرق الدفع', 'Payment methods'),
      reserveTitleSpace: true,
      topPadding: 16,
      lightTopWashAtStart: !p.dark,
      children: [
        _PaymentNotice(
          bbCopy(
            context,
            'أمثلة للمعاينة فقط. لا يمكنك إضافة بطاقة أو شحن محفظة، ولا يتم خصم أي مبلغ.',
            'These are read-only examples. You can’t add a card or top up a wallet, and nothing is charged.',
          ),
        ),
        const SizedBox(height: 14),
        const _WalletExample(),
        const SizedBox(height: 20),
        _MethodsTitle(bbCopy(context, 'بطاقات تجريبية', 'Sample cards')),
        const SizedBox(height: 10),
        _MethodRow(
          kind: 'visa',
          title: 'Visa •••• $_visaEnding',
          detail: sample,
        ),
        const SizedBox(height: 10),
        _MethodRow(
          kind: 'mastercard',
          title: 'Mastercard •••• 7710',
          detail: sample,
        ),
        const SizedBox(height: 10),
        BloomAction(
          label: open,
          radius: 16,
          color: p.background,
          border: p.border,
          onTap: () => showBloomPage(
            context,
            (_) => PaymentCardPreviewScreen(preview: preview),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 10),
            child: Text(
              open,
              textAlign: TextAlign.center,
              style: bbText(14, p.text, weight: 700, line: 20),
            ),
          ),
        ),
        const SizedBox(height: 20),
        _MethodsTitle(
          bbCopy(context, 'خيارات المحاكاة', 'Simulated checkout options'),
        ),
        const SizedBox(height: 10),
        _MethodRow(
          kind: 'apple',
          title: 'Apple Pay',
          detail: bbCopy(
            context,
            'يحاكي فشل الدفع فقط',
            'Simulates a payment failure',
          ),
        ),
        const SizedBox(height: 10),
        _MethodRow(
          kind: 'cash',
          title: bbCopy(context, 'الدفع عند الاستلام', 'Cash on delivery'),
          detail: bbCopy(context, 'خيار تجريبي فقط', 'Demo option only'),
        ),
      ],
    );
  }
}

class _PaymentNotice extends StatelessWidget {
  const _PaymentNotice(this.message);

  final String message;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.wash,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Text(message, style: bbText(14, p.text, line: 20)),
    );
  }
}

class _MethodsTitle extends StatelessWidget {
  const _MethodsTitle(this.label);

  final String label;

  @override
  Widget build(BuildContext context) => Semantics(
    header: true,
    child: Text(
      label,
      style: bbText(17, BloomColors.of(context).text, weight: 800, line: 24),
    ),
  );
}

class _WalletExample extends StatelessWidget {
  const _WalletExample();

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.card,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: p.border),
      ),
      child: Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 12,
        runSpacing: 8,
        children: [
          Text(
            bbCopy(context, 'رصيد تجريبي للمحفظة', 'Sample wallet balance'),
            style: bbText(14, p.text, weight: 700, line: 20),
          ),
          Text(
            bbCopy(context, '₪ 45.00', '45.00 ₪'),
            textDirection: TextDirection.ltr,
            style: bbText(20, p.brandText, weight: 800, line: 26),
          ),
        ],
      ),
    );
  }
}

class _MethodRow extends StatelessWidget {
  const _MethodRow({
    required this.kind,
    required this.title,
    required this.detail,
  });

  final String kind, title, detail;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Container(
      constraints: const BoxConstraints(minHeight: 66),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: p.background,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: p.border),
      ),
      child: Row(
        spacing: 12,
        children: [
          _Mark(kind),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 3,
              children: [
                Text(
                  title,
                  textDirection: kind == 'cash' ? null : TextDirection.ltr,
                  style: bbText(14, p.text, weight: 700, line: 20),
                ),
                Text(detail, style: bbText(13, p.secondary, line: 18)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Mark extends StatelessWidget {
  const _Mark(this.kind);
  final String kind;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final light = !p.dark;
    final enLight = light && Directionality.of(context) == TextDirection.ltr;
    final label = switch (kind) {
      'visa' => 'VISA',
      'apple' => 'Pay',
      'cash' => '₪',
      _ => '●●',
    };
    return ExcludeSemantics(
      child: Container(
        width: 52,
        height: 34,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(10),
          border: kind == 'apple' || kind == 'cash'
              ? null
              : Border.all(color: p.border),
          color: switch (kind) {
            'apple' => p.text,
            'cash' => Color(light ? 0xFFEDF9F0 : 0xFF0F2A1C),
            _ => p.background,
          },
        ),
        child: switch (kind) {
          'cash' => BloomGlyph(
            _glyph(context, 'cash'),
            size: 18,
            color: light ? const Color(0xFF15803D) : null,
          ),
          'mastercard' => Stack(
            children: [
              const SizedBox(width: 26, height: 16),
              for (int i = 0; i < 2; i++)
                PositionedDirectional(
                  start: 10.0 * i,
                  child: Container(
                    width: 16,
                    height: 16,
                    decoration: BoxDecoration(
                      color: Color(
                        (i == 0) != enLight ? 0xFFF79E1A : 0xFFEB001C,
                      ),
                      shape: BoxShape.circle,
                    ),
                  ),
                ),
            ],
          ),
          _ => Text(
            label,
            style: bbText(
              13,
              kind == 'apple'
                  ? p.background
                  : light
                  ? const Color(0xFF181A61)
                  : p.text,
              weight: 700,
            ),
          ),
        },
      ),
    );
  }
}

class PaymentCardPreviewScreen extends StatelessWidget {
  const PaymentCardPreviewScreen({super.key, required this.preview});

  final bool preview;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return AccountShell(
      preview: preview,
      title: bbCopy(context, 'معاينة البطاقة', 'Card preview'),
      reserveTitleSpace: true,
      topPadding: 16,
      lightTopWashAtStart: !p.dark,
      children: [
        _PaymentNotice(
          bbCopy(
            context,
            'هذه بطاقة تجريبية ببيانات مخفية. لا يتم جمع أو حفظ أي بيانات بطاقة.',
            'This is a masked, fictional card. The demo doesn’t collect or save any card details.',
          ),
        ),
        const SizedBox(height: 20),
        Align(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 410),
            child: Semantics(
              image: true,
              excludeSemantics: true,
              label: bbCopy(
                context,
                'بطاقة فيزا تجريبية تنتهي بالرقم $_visaEnding',
                'Sample Visa ending in $_visaEnding',
              ),
              child: Container(
                width: double.infinity,
                constraints: const BoxConstraints(minHeight: 168),
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(24),
                  gradient: const LinearGradient(
                    colors: [Color(0xFF8C0000), Color(0xFFC71009)],
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Row(
                      spacing: 8,
                      children: [
                        Expanded(
                          child: Text(
                            bbCopy(context, 'بطاقة تجريبية', 'SAMPLE CARD'),
                            style: bbText(
                              13,
                              Colors.white,
                              weight: 700,
                              line: 18,
                            ),
                          ),
                        ),
                        Text(
                          'VISA',
                          style: bbText(
                            22,
                            Colors.white,
                            weight: 800,
                            line: 30,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 37),
                    Text(
                      '•••• $_visaEnding',
                      textDirection: TextDirection.ltr,
                      style: bbText(24, Colors.white, weight: 800, line: 32),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import 'account_shell.dart';

String _glyph(BuildContext context, String key) =>
    'payment-${bbCopy(context, 'ar', 'en')}-dark-$key';

bool _arabicLight(BuildContext context) =>
    !BloomColors.of(context).dark &&
    Directionality.of(context) == TextDirection.rtl;

/// Masked wallet examples; no selection, top-up, wallet setup or payment requests.
class PaymentMethodsScreen extends StatelessWidget {
  const PaymentMethodsScreen({super.key, required this.preview});
  final bool preview;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    final styled = p.dark || arLight;
    final methods = [
      (
        'visa',
        'Visa •••• 4821',
        bbCopy(context, 'تنتهي 08/28', 'Expires 08/28'),
      ),
      (
        'mastercard',
        'Mastercard •••• 7710',
        bbCopy(context, 'تنتهي 11/27', 'Expires 11/27'),
      ),
      (
        'apple',
        'Apple Pay',
        bbCopy(context, 'دفع سريع وآمن', 'Fast & secure payment'),
      ),
      (
        'cash',
        bbCopy(context, 'الدفع عند الاستلام', 'Cash on delivery'),
        bbCopy(context, 'ادفع نقدًا للمندوب', 'Pay the driver in cash'),
      ),
    ];
    final add = bbCopy(context, 'إضافة بطاقة جديدة', 'Add new card');
    return AccountShell(
      preview: preview,
      title: bbCopy(context, 'طرق الدفع', 'Payment methods'),
      lightTopWashAtStart: arLight,
      backGlyph: p.dark
          ? bbCopy(context, _glyph(context, 'methodsBack'), 'coupons-back')
          : 'coupons-back',
      children: [
        const _Wallet(),
        if (styled) const SizedBox(height: 14),
        _MethodsTitle(bbCopy(context, 'بطاقاتي', 'My cards')),
        for (final (i, method) in methods.take(2).indexed) ...[
          const SizedBox(height: 14),
          _MethodRow(
            kind: method.$1,
            title: method.$2,
            detail: method.$3,
            selected: i == 0,
          ),
        ],
        if (styled) const SizedBox(height: 14),
        SizedBox(
          height: 50,
          child: CustomPaint(
            foregroundPainter: styled ? _DashedOutline(p.brand) : null,
            child: BloomAction(
              radius: 16,
              onTap: styled
                  ? () => showBloomPage(
                      context,
                      (_) => AddCardScreen(preview: preview),
                    )
                  : null,
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                spacing: 8,
                children: [
                  Text(
                    add,
                    style: bbText(14, p.brandText, weight: 700, line: 20),
                  ),
                  if (styled)
                    BloomGlyph(
                      _glyph(context, 'add'),
                      size: 18,
                      color: arLight ? p.brand : null,
                    ),
                ],
              ),
            ),
          ),
        ),
        if (styled) const SizedBox(height: 14),
        _MethodsTitle(bbCopy(context, 'طرق أخرى', 'Other methods')),
        for (final (kind, title, detail) in methods.skip(2)) ...[
          const SizedBox(height: 14),
          _MethodRow(kind: kind, title: title, detail: detail),
        ],
      ],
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
      style: bbText(17, BloomColors.of(context).text, weight: 700, line: 24),
    ),
  );
}

class _Wallet extends StatelessWidget {
  const _Wallet();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final arLight = _arabicLight(context);
    return Container(
      height: 92,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: p.brand,
        borderRadius: BorderRadius.circular(22),
        boxShadow: arLight ? bbBrandShadow : null,
        gradient: p.dark || arLight
            ? const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [Color(0xFFF24D4D), Color(0xFFB80D14)],
              )
            : null,
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Column(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                bbCopy(context, 'رصيد المحفظة', 'Wallet balance'),
                style: bbText(14, Colors.white, weight: 700, line: 20),
              ),
              Text.rich(
                TextSpan(
                  children: [
                    if (ar)
                      TextSpan(
                        text: '₪ ',
                        style: bbText(14, Colors.white, weight: 700),
                      ),
                    TextSpan(
                      text: '45.00',
                      style: bbText(28, Colors.white, weight: 700, line: 34),
                    ),
                    if (!ar)
                      TextSpan(
                        text: ' ₪',
                        style: bbText(14, Colors.white, weight: 700),
                      ),
                  ],
                ),
                textDirection: TextDirection.ltr,
              ),
            ],
          ),
          SizedBox(
            width: ar ? 79 : 87,
            height: 32,
            child: BloomAction(
              color: p.background,
              radius: 99,
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                spacing: 6,
                children: [
                  Text(
                    bbCopy(context, 'شحن', 'Top up'),
                    style: bbText(12, p.brandText, weight: 700, line: 16),
                  ),
                  if (p.dark || arLight)
                    BloomGlyph(
                      _glyph(context, 'plus'),
                      size: 14,
                      color: arLight ? p.brand : null,
                    ),
                ],
              ),
            ),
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
    this.selected = false,
  });
  final String kind, title, detail;
  final bool selected;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    return Semantics(
      selected: selected,
      enabled: false,
      child: Container(
        constraints: const BoxConstraints(minHeight: 68),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: selected
              ? Color(p.dark ? 0xFF2A1517 : 0xFFFFF1F0)
              : p.background,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(
            color: (p.dark || arLight) && selected
                ? const Color(0xFFFFBCB7)
                : p.border,
            width: p.dark && selected ? 1.5 : 1,
          ),
        ),
        child: Row(
          spacing: 12,
          children: [
            Container(
              width: 22,
              height: 22,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: p.background,
                border: Border.all(
                  color: selected ? p.brand : p.border,
                  width: selected ? 6 : 1,
                ),
              ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 2,
                children: [
                  Wrap(
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: 6,
                    children: [
                      Text(
                        title,
                        textDirection: kind == 'cash'
                            ? null
                            : TextDirection.ltr,
                        style: bbText(14, p.text, weight: 700, line: 20),
                      ),
                      if (selected)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: Color(p.dark ? 0xFF0F2A1C : 0xFFF0FDF4),
                            borderRadius: BorderRadius.circular(99),
                          ),
                          child: Text(
                            bbCopy(context, 'الافتراضية', 'Default'),
                            style: bbText(
                              12,
                              Color(p.dark ? 0xFF6EE7A0 : 0xFF15803D),
                              line: 16,
                            ),
                          ),
                        ),
                    ],
                  ),
                  Text(detail, style: bbText(12, p.muted, line: 16)),
                ],
              ),
            ),
            _Mark(kind),
          ],
        ),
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
    final arLight = _arabicLight(context);
    final label = switch (kind) {
      'visa' => 'VISA',
      'apple' => 'Pay',
      'cash' => '₪',
      _ => '●●',
    };
    if (!p.dark && !arLight) {
      return Text(label, style: bbText(13, p.text, weight: 700));
    }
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
            'cash' => Color(arLight ? 0xFFEDF9F0 : 0xFF0F2A1C),
            _ => p.background,
          },
        ),
        child: switch (kind) {
          'cash' => BloomGlyph(
            _glyph(context, 'cash'),
            size: 18,
            color: arLight ? const Color(0xFF15803D) : null,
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
                      color: Color(i == 0 ? 0xFFF79E1A : 0xFFEB001C),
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
                  : arLight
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

class _DashedOutline extends CustomPainter {
  const _DashedOutline(this.color);
  final Color color;
  @override
  void paint(Canvas canvas, Size size) {
    final rect = (Offset.zero & size).deflate(.5);
    final line = Paint()
      ..color = color
      ..strokeWidth = 1
      ..style = PaintingStyle.stroke;
    final path = Path()
      ..addRRect(RRect.fromRectAndRadius(rect, const Radius.circular(16)));
    for (final metric in path.computeMetrics()) {
      for (double i = 0; i < metric.length; i += 7) {
        canvas.drawPath(
          metric.extractPath(i, math.min(i + 4, metric.length)),
          line,
        );
      }
    }
  }

  @override
  bool shouldRepaint(_DashedOutline oldDelegate) => oldDelegate.color != color;
}

/// Source boards 337:677, 338:5436 and 342:6505. No editable card fields.
class AddCardScreen extends StatelessWidget {
  const AddCardScreen({super.key, required this.preview});
  final bool preview;
  static const masked = '4821  ••••  ••••  1290';
  static const fixtureName = 'ZEINAB ALMUDALAL';
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    return AccountShell(
      preview: preview,
      topPadding: arLight ? 29 : 14,
      lightTopWashAtStart: arLight,
      onFooter: arLight ? () => Navigator.of(context).maybePop() : null,
      title: bbCopy(context, 'إضافة بطاقة', 'Add card'),
      backGlyph: arLight
          ? 'coupons-back'
          : bbCopy(context, _glyph(context, 'addBack'), 'coupons-back'),
      footer: bbCopy(context, 'حفظ البطاقة', 'Save card'),
      children: [
        Semantics(
          image: true,
          label: bbCopy(
            context,
            'عرض تجريبي بقيم مخفية. لا يمكن إدخال أو حفظ أي بيانات بطاقة.',
            'Static demo with masked values. No card data can be entered or saved.',
          ),
          child: const _CardPreview(),
        ),
        const SizedBox(height: 16),
        AccountFixtureField(
          label: bbCopy(context, 'رقم البطاقة', 'Card number'),
          value: masked,
          borderColor: p.brand,
          valueDirection: TextDirection.ltr,
        ),
        const SizedBox(height: 16),
        AccountFixtureField(
          label: bbCopy(context, 'الاسم على البطاقة', 'Name on card'),
          value: fixtureName,
          dim: true,
          valueDirection: TextDirection.ltr,
        ),
        const SizedBox(height: 16),
        Row(
          spacing: 12,
          children: [
            Expanded(
              child: AccountFixtureField(
                label: bbCopy(context, 'تاريخ الانتهاء', 'Expiry date'),
                value: '08/28',
                dim: true,
                valueDirection: TextDirection.ltr,
              ),
            ),
            const Expanded(
              child: AccountFixtureField(label: 'CVV', value: '•••', dim: true),
            ),
          ],
        ),
        const SizedBox(height: 16),
        Row(
          spacing: 10,
          children: [
            Expanded(
              child: Text(
                bbCopy(
                  context,
                  'احفظ البطاقة للطلبات القادمة',
                  'Save card for future orders',
                ),
                style: bbText(14, p.text, line: 20),
              ),
            ),
            const AccountFixtureSwitch(checked: true),
          ],
        ),
        const SizedBox(height: 16),
        Text(
          arLight
              ? 'عرض تجريبي. لا يمكن إدخال بيانات البطاقة أو حفظها.'
              : bbCopy(
                  context,
                  '🔒 بياناتك مشفّرة ولا نحفظ رمز CVV',
                  '🔒 Your data is encrypted and we never store your CVV',
                ),
          style: bbText(12, p.secondary, line: 16),
        ),
      ],
    );
  }
}

class _CardPreview extends StatelessWidget {
  const _CardPreview();
  @override
  Widget build(BuildContext context) {
    const ink = Colors.white;
    final arLight = _arabicLight(context);
    return ExcludeSemantics(
      child: Container(
        height: 200,
        clipBehavior: Clip.hardEdge,
        decoration: BoxDecoration(
          boxShadow: arLight ? bbBrandShadow : null,
          borderRadius: BorderRadius.circular(24),
          gradient: const LinearGradient(
            colors: [Color(0xFF8C0000), Color(0xFFED1A0F)],
          ),
        ),
        child: Stack(
          children: [
            PositionedDirectional(
              end: -60,
              top: -90,
              child: Container(
                width: 220,
                height: 220,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: Color(arLight ? 0x17FFFFFF : 0x2E0E1014),
                ),
              ),
            ),
            PositionedDirectional(
              end: 22,
              top: 22,
              child: Text(
                'VISA',
                style: bbText(22, ink, weight: 700, line: 27),
              ),
            ),
            PositionedDirectional(
              start: 22,
              top: 24,
              child: Container(
                width: 40,
                height: 30,
                decoration: BoxDecoration(
                  color: const Color(0xFFFFD173),
                  borderRadius: BorderRadius.circular(8),
                ),
              ),
            ),
            PositionedDirectional(
              end: 22,
              top: 104,
              child: Text(
                AddCardScreen.masked,
                textDirection: TextDirection.ltr,
                style: bbText(20, ink, line: 24).copyWith(letterSpacing: 1.5),
              ),
            ),
            PositionedDirectional(
              start: 22,
              top: 160,
              child: Text(
                '08/28',
                textDirection: TextDirection.ltr,
                style: bbText(13, ink, line: 16),
              ),
            ),
            PositionedDirectional(
              end: 22,
              top: 160,
              child: Text(
                AddCardScreen.fixtureName,
                textDirection: TextDirection.ltr,
                style: bbText(13, ink, line: 16),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

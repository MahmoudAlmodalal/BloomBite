import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';

String feedbackGlyph(BuildContext context, String name) =>
    'order-feedback-${bbCopy(context, 'ar', 'en')}-dark-$name';

/// Figma 337:438, 357:5475, 338:4718 and 342:5663. Submitting returns Home without writing a review.
class RateOrderScreen extends StatelessWidget {
  const RateOrderScreen({super.key, required this.preview});
  final bool preview;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final chips = ar
        ? [
            ('تغليف ممتاز', false),
            ('توصيل سريع', true),
            ('طعم لذيذ', true),
            ('سعر مناسب', true),
            ('الكمية مناسبة', false),
            ('ساخن وطازج', false),
          ]
        : [
            ('Hot & fresh', false),
            ('Fair price', true),
            ('Good portion', false),
            ('Great packaging', false),
            ('Fast delivery', true),
            ('Great taste', true),
          ];
    return BloomPage(
      child: Stack(
        children: [
          if (!p.dark)
            PositionedDirectional(
              top: preview ? 110 : 64,
              start: 0,
              width: 160,
              height: 40,
              child: const DecoratedBox(
                decoration: BoxDecoration(
                  gradient: RadialGradient(
                    center: AlignmentDirectional.topStart,
                    radius: 1,
                    colors: [Color(0xb3fff1f0), Color(0x00fff1f0)],
                  ),
                ),
              ),
            ),
          Column(
            children: [
              BloomPageTitle(
                title: bbCopy(context, 'تقييم الطلب', 'Rate order'),
                preview: preview,
                backGlyph: ar
                    ? p.dark
                          ? feedbackGlyph(context, 'rateBack')
                          : 'cart-back'
                    : 'orders-en-dark-back',
                flipBack: ar && !p.dark,
                height: 64,
                backRadius: 16,
                titleSize: 20,
                buttonSize: 44,
                buttonShadow: bbShadow,
              ),
              Expanded(
                child: ScrollConfiguration(
                  behavior: ScrollConfiguration.of(context)
                      .copyWith(scrollbars: false),
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(20, 29, 20, 114),
                    children: [
                      _Panel(
                        minHeight: p.dark ? 0 : 208,
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          spacing: 12,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              spacing: 12,
                              children: [
                                _Badge('rated', size: 52, fill: p.brand),
                                Flexible(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    spacing: 4,
                                    children: [
                                      Text(
                                        bbCopy(
                                          context,
                                          'مطعم إيطاليانو',
                                          'Italiano Restaurant',
                                        ),
                                        style: bbText(
                                          17,
                                          p.text,
                                          weight: 700,
                                          line: 24,
                                        ),
                                      ),
                                      Text(
                                        bbCopy(
                                          context,
                                          'طلب #258741 · 2 صنف · 52.00 ₪',
                                          'Order #258741 · 2 items · ₪52.00',
                                        ),
                                        style: bbText(
                                          12,
                                          p.secondary,
                                          line: 16,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                            Text(
                              bbCopy(
                                context,
                                'كيف كان طلبك؟',
                                'How was your order?',
                              ),
                              style: bbText(20, p.text, weight: 700, line: 28),
                            ),
                            const _Stars(driver: false),
                            Text(
                              bbCopy(
                                context,
                                'ممتاز! 4 من 5',
                                'Excellent! 4 out of 5',
                              ),
                              style: bbText(14, p.brand, weight: 700, line: 20),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                      Text(
                        bbCopy(
                          context,
                          'شو عجبك أكثر؟',
                          'What did you like most?',
                        ),
                        style: bbText(17, p.text, weight: 700, line: 24),
                      ),
                      const SizedBox(height: 16),
                      ConstrainedBox(
                        constraints: const BoxConstraints(minHeight: 134),
                        child: Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            for (int i = 0; i < chips.length; i++)
                              Semantics(
                                selected: chips[i].$2,
                                enabled: false,
                                button: true,
                                child: Container(
                                  height: 40,
                                  width: ar
                                      ? [
                                          107.0,
                                          112.0,
                                          90.0,
                                          112.0,
                                          120.0,
                                          115.0,
                                        ][i]
                                      : null,
                                  padding: EdgeInsets.symmetric(
                                    horizontal: ar ? 6 : 16,
                                  ),
                                  alignment: ar ? Alignment.center : null,
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.circular(99),
                                    color: chips[i].$2 ? p.brand : p.background,
                                    border: Border.all(
                                      color: chips[i].$2 ? p.brand : p.border,
                                    ),
                                  ),
                                  child: FittedBox(
                                    fit: BoxFit.scaleDown,
                                    child: Text(
                                      chips[i].$1,
                                      style: bbText(
                                        14,
                                        chips[i].$2 ? p.background : p.text,
                                        weight: 700,
                                        line: 20,
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 16),
                      Text(
                        bbCopy(
                          context,
                          'أضف ملاحظة (اختياري)',
                          'Add a note (optional)',
                        ),
                        style: bbText(14, p.text, weight: 700, line: 20),
                      ),
                      const SizedBox(height: 8),
                      Container(
                        height: 52,
                        alignment: AlignmentDirectional.centerStart,
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        decoration: BoxDecoration(
                          border: Border.all(color: p.border),
                          borderRadius: BorderRadius.circular(16),
                        ),
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          alignment: AlignmentDirectional.centerStart,
                          child: Text(
                            bbCopy(
                              context,
                              'الأكل كان رائع والمندوب لطيف جدًا 👌',
                              'The food was amazing and the driver was very kind 👌',
                            ),
                            maxLines: 1,
                            style: bbText(14, p.muted, line: 20),
                          ),
                        ),
                      ),
                      const SizedBox(height: 16),
                      _Panel(
                        child: Row(
                          spacing: 10,
                          children: [
                            _Badge('bike', size: 40, fill: p.wash),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                spacing: 2,
                                children: [
                                  Text(
                                    bbCopy(
                                      context,
                                      'قيّم المندوب',
                                      'Rate the driver',
                                    ),
                                    style: bbText(
                                      14,
                                      p.text,
                                      weight: 700,
                                      line: 20,
                                    ),
                                  ),
                                  Text(
                                    bbCopy(
                                      context,
                                      'أحمد · دراجة نارية',
                                      'Ahmad · Motorbike',
                                    ),
                                    style: bbText(12, p.secondary, line: 16),
                                  ),
                                ],
                              ),
                            ),
                            const Flexible(child: _Stars(driver: true)),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: DecoratedBox(
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [Color(0x00ffffff), Colors.white, Colors.white],
                  stops: [0, .3, 1],
                ),
              ),
              child: Padding(
                padding: EdgeInsets.fromLTRB(20, 12, 20, preview ? 30 : 12),
                child: SizedBox(
                  height: 54,
                  child: BloomAction(
                    color: p.brand,
                    radius: 20,
                    shadow: bbBrandShadow,
                    onTap: () =>
                        Navigator.of(context).popUntil((r) => r.isFirst),
                    child: Center(
                      child: Text(
                        bbCopy(context, 'إرسال التقييم', 'Submit review'),
                        style: bbText(16, Colors.white, weight: 700),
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

class _Panel extends StatelessWidget {
  const _Panel({required this.child, this.minHeight = 0});
  final Widget child;
  final double minHeight;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Container(
      padding: const EdgeInsets.all(16),
      constraints: BoxConstraints(minHeight: minHeight),
      decoration: BoxDecoration(
        color: p.background,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: p.border),
      ),
      child: child,
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge(this.glyph, {required this.size, required this.fill});
  final String glyph;
  final double size;
  final Color fill;
  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      color: fill,
      borderRadius: BorderRadius.circular(size == 52 ? 16 : 12),
    ),
    child: BloomGlyph(
      feedbackGlyph(context, glyph),
      size: 22,
      color: BloomColors.of(context).dark
          ? null
          : glyph == 'rated'
          ? Colors.white
          : BloomColors.of(context).brand,
    ),
  );
}

class _Stars extends StatelessWidget {
  const _Stars({required this.driver});
  final bool driver;
  @override
  Widget build(BuildContext context) => Semantics(
    image: true,
    label: driver
        ? bbCopy(context, '٥ من ٥ نجوم', '5 out of 5 stars')
        : bbCopy(context, '٤ من ٥ نجوم', '4 out of 5 stars'),
    child: FittedBox(
      fit: BoxFit.scaleDown,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: driver ? 4 : 10,
        children: [
          for (int i = 0; i < 5; i++)
            BloomGlyph(
              feedbackGlyph(
                context,
                driver
                    ? 'smallStar'
                    : i == 4
                    ? 'emptyStar'
                    : 'star',
              ),
              size: driver
                  ? 17
                  : !BloomColors.of(context).dark &&
                        Directionality.of(context) == TextDirection.rtl
                  ? 38
                  : 32,
              color: !BloomColors.of(context).dark && !driver && i == 4
                  ? BloomColors.of(context).border
                  : null,
            ),
        ],
      ),
    ),
  );
}

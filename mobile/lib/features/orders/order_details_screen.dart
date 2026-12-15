import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../commerce/cart_screen.dart';

String detailBack(BuildContext context) => !BloomColors.of(context).dark
    ? 'cart-back'
    : bbCopy(context, 'order-details-ar-dark-back', 'orders-en-dark-back');

String detailGlyph(BuildContext context, String name) =>
    'order-details-${bbCopy(context, 'ar', 'en')}-dark-$name';

bool _englishLight(BuildContext context) =>
    !BloomColors.of(context).dark &&
    Directionality.of(context) == TextDirection.ltr;

/// Shared reference order, Figma 357:5365, 338:4608 and 342:5553.
class OrderDetailsScreen extends StatelessWidget {
  const OrderDetailsScreen({
    super.key,
    required this.preview,
    required this.cartPage,
    this.onTracking,
    this.onHelp,
  });
  final bool preview;
  final WidgetBuilder cartPage;
  final WidgetBuilder? onTracking, onHelp;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final title = bbCopy(context, 'تفاصيل الطلب', 'Order details');
    final englishLight = _englishLight(context);
    final help = bbCopy(context, 'المساعدة', 'Help');
    return BloomPage(
      child: Column(
        children: [
          if (preview) const BloomPreviewStatus(),
          SizedBox(
            height: 64,
            width: double.infinity,
            child: Stack(
              alignment: Alignment.center,
              children: [
                Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  spacing: 2,
                  children: [
                    Semantics(
                      header: true,
                      child: Text(
                        title,
                        style: bbText(20, p.text, weight: 700, line: 28),
                      ),
                    ),
                    Text(
                      '#258741',
                      textDirection: TextDirection.ltr,
                      style: bbText(13, p.muted, line: 16),
                    ),
                  ],
                ),
                PositionedDirectional(
                  start: 20,
                  child: DetailIcon(
                    label: englishLight
                        ? help
                        : bbCopy(context, 'رجوع', 'Back'),
                    glyph: englishLight
                        ? detailGlyph(context, 'help')
                        : detailBack(context),
                    ink: englishLight ? p.text : null,
                    onTap: englishLight
                        ? (onHelp == null
                              ? null
                              : () => showBloomPage(context, onHelp!))
                        : () => Navigator.of(context).maybePop(),
                  ),
                ),
                if (p.dark)
                  PositionedDirectional(
                    end: 20,
                    child: DetailIcon(
                      label: help,
                      glyph: detailGlyph(context, 'help'),
                      onTap: onHelp == null
                          ? null
                          : () => showBloomPage(context, onHelp!),
                    ),
                  ),
              ],
            ),
          ),
          Expanded(
            child: ScrollConfiguration(
              behavior: ScrollConfiguration.of(context)
                  .copyWith(scrollbars: false),
              child: ListView(
                padding: const EdgeInsets.fromLTRB(20, 6, 20, 20),
                children: [
                  _Status(onTracking: onTracking),
                  const SizedBox(height: 14),
                  const _Items(),
                  const SizedBox(height: 14),
                  const _Payment(),
                  const SizedBox(height: 14),
                  const _Info(),
                ],
              ),
            ),
          ),
          Padding(
            padding: EdgeInsets.fromLTRB(20, 12, 20, preview ? 30 : 12),
            child: Row(
              spacing: 10,
              children: [
                Expanded(
                  child: _Link(
                    label: bbCopy(context, 'إعادة الطلب', 'Reorder'),
                    glyph: 'undo',
                    color: p.background,
                    ink: p.brandText,
                    border: p.brand,
                    target: cartPage,
                  ),
                ),
                Expanded(
                  child: _Link(
                    label: bbCopy(
                      context,
                      'مساعدة في الطلب',
                      'Get help with order',
                    ),
                    glyph: 'helpSmall',
                    color: Color(p.dark ? 0xFF2A1517 : 0xFFFFF1F0),
                    ink: p.text,
                    target: onHelp,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class DetailIcon extends StatelessWidget {
  const DetailIcon({
    super.key,
    required this.label,
    required this.glyph,
    this.onTap,
    this.fill,
    this.ink,
  });
  final String label, glyph;
  final VoidCallback? onTap;
  final Color? fill, ink;
  @override
  Widget build(BuildContext context) => SizedBox.square(
    dimension: 44,
    child: BloomAction(
      label: label,
      onTap: onTap,
      color: fill ?? BloomColors.of(context).background,
      radius: 16,
      shadow: bbShadow,
      child: Center(child: BloomGlyph(glyph, size: 20, color: ink)),
    ),
  );
}

class _Card extends StatelessWidget {
  const _Card({required this.child, this.color});
  final Widget child;
  final Color? color;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: color ?? p.background,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: p.border),
        boxShadow: p.dark ? null : bbShadow,
      ),
      child: child,
    );
  }
}

class _Status extends StatelessWidget {
  const _Status({this.onTracking});
  final WidgetBuilder? onTracking;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return _Card(
      color: p.background,
      child: Row(
        spacing: 8,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 2,
              children: [
                Text(
                  bbCopy(context, 'جاري التوصيل', 'Out for delivery'),
                  style: bbText(
                    17,
                    Color(p.dark ? 0xFF6EE7A0 : 0xFF15803D),
                    weight: 700,
                    line: 24,
                  ),
                ),
                Text(
                  bbCopy(
                    context,
                    'يصل خلال 12 - 18 دقيقة',
                    'Arrives in 12 - 18 min',
                  ),
                  style: bbText(12, p.secondary, line: 16),
                ),
              ],
            ),
          ),
          SizedBox(
            width: 80,
            child: _Link(
              label: bbCopy(context, 'تتبع', 'Track'),
              glyph: 'pin',
              color: p.brand,
              ink: Colors.white,
              target: onTracking,
              height: 32,
              radius: 99,
            ),
          ),
        ],
      ),
    );
  }
}

class _Link extends StatelessWidget {
  const _Link({
    required this.label,
    required this.glyph,
    required this.color,
    required this.ink,
    this.target,
    this.border,
    this.height = 48,
    this.radius = 16,
  });
  final String label, glyph;
  final Color color, ink;
  final Color? border;
  final WidgetBuilder? target;
  final double height, radius;
  @override
  Widget build(BuildContext context) => SizedBox(
    height: height,
    child: BloomAction(
      color: color,
      border: border,
      radius: radius,
      onTap: target == null ? null : () => showBloomPage(context, target!),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8),
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            spacing: 6,
            children: [
              Text(
                label,
                style: bbText(
                  height == 32 ? 12 : 14,
                  ink,
                  weight: 700,
                  line: 20,
                ),
              ),
              if (BloomColors.of(context).dark || _englishLight(context))
                BloomGlyph(
                  detailGlyph(context, glyph),
                  size: _englishLight(context) ? (height == 32 ? 14 : 18) : 16,
                  color: ink,
                ),
            ],
          ),
        ),
      ),
    ),
  );
}

class _Items extends StatelessWidget {
  const _Items();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final rows = [
      (
        'search/napoli.jpg',
        bbCopy(
          context,
          'بيتزا مارغريتا - مطعم إيطاليانو',
          'Margherita Pizza \u2013 Italiano Restaurant',
        ),
        bbCopy(context, 'وسط • عجينة تقليدية', 'Medium • Classic crust'),
        22,
      ),
      (
        'account/pasta-alfredo.jpg',
        bbCopy(
          context,
          'باستا ألفريدو - مطعم إيطاليانو',
          'Pasta Alfredo \u2013 Italiano Restaurant',
        ),
        bbCopy(context, 'حجم عادي', 'Regular size'),
        25,
      ),
    ];
    return _Card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 12,
        children: [
          Text(
            bbCopy(context, 'الأصناف (2)', 'Items (2)'),
            style: bbText(17, p.text, weight: 700, line: 24),
          ),
          for (final (image, name, detail, price) in rows)
            Row(
              spacing: 12,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: Image.asset(
                    'assets/figma/$image',
                    width: 56,
                    height: 52,
                    fit: BoxFit.cover,
                    excludeFromSemantics: true,
                  ),
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 2,
                    children: [
                      Text(
                        name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: bbText(14, p.text, weight: 700, line: 20),
                      ),
                      Text(detail, style: bbText(12, p.muted, line: 16)),
                    ],
                  ),
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    if (p.dark || _englishLight(context))
                      Text(
                        price.toStringAsFixed(2),
                        style: bbText(14, p.text, weight: 700, line: 17),
                      )
                    else
                      CartAmount(price),
                    Text('x1', style: bbText(12, p.muted, line: 15)),
                  ],
                ),
              ],
            ),
        ],
      ),
    );
  }
}

class _Payment extends StatelessWidget {
  const _Payment();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return _Card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 12,
        children: [
          Text(
            bbCopy(context, 'ملخص الدفع', 'Payment summary'),
            style: bbText(17, p.text, weight: 700, line: 24),
          ),
          for (final (label, amount) in [
            (bbCopy(context, 'مجموع الطلبات', 'Subtotal'), 47),
            (bbCopy(context, 'رسوم التوصيل', 'Delivery fee'), 10),
            (bbCopy(context, 'الخصم', 'Discount'), 5),
          ])
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(label, style: bbText(14, p.secondary, line: 20)),
                _SummaryAmount(amount, discount: amount == 5),
              ],
            ),
          Divider(height: 1, thickness: 1, color: p.border),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                bbCopy(context, 'الإجمالي', 'Total'),
                style: bbText(17, p.text, weight: 700, line: 24),
              ),
              const _SummaryAmount(52, total: true),
            ],
          ),
        ],
      ),
    );
  }
}

class _SummaryAmount extends StatelessWidget {
  const _SummaryAmount(
    this.amount, {
    this.discount = false,
    this.total = false,
  });
  final int amount;
  final bool discount, total;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ink = total
        ? p.brandText
        : discount
        ? Color(p.dark ? 0xFF6EE7A0 : 0xFF15803D)
        : p.text;
    final size = total ? 20.0 : 14.0;
    if (!_englishLight(context)) {
      return CartAmount(amount, color: ink, size: size, discount: discount);
    }
    return Row(
      spacing: 3,
      crossAxisAlignment: CrossAxisAlignment.baseline,
      textBaseline: TextBaseline.alphabetic,
      children: [
        Text(
          '${amount.toStringAsFixed(2)}${discount ? '-' : ''}',
          style: bbText(size, ink, weight: 700, line: size + 4),
        ),
        Text(
          '₪',
          style: bbText(
            total ? 14 : 12,
            ink,
            weight: total ? 700 : 400,
            line: total ? 20 : 16,
          ),
        ),
      ],
    );
  }
}

class _Info extends StatelessWidget {
  const _Info();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return _Card(
      child: Column(
        spacing: 12,
        children: [
          for (final (label, value, glyph) in [
            (
              bbCopy(context, 'عنوان التوصيل', 'Delivery address'),
              bbCopy(
                context,
                'البيت - حي الرمال، شارع الشهداء',
                'Home \u2013 Al Rimal, Al Shuhada St.',
              ),
              'address',
            ),
            (
              bbCopy(context, 'طريقة الدفع', 'Payment method'),
              bbCopy(context, 'بطاقة بنكية •••• 4821', 'Bank card •••• 4821'),
              'card',
            ),
            (
              bbCopy(context, 'وقت الطلب', 'Order time'),
              bbCopy(context, '12 ديسمبر، 08:24 م', 'Dec 12, 08:24 PM'),
              'time',
            ),
          ])
            Row(
              spacing: 10,
              children: [
                Container(
                  width: 36,
                  height: 36,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: Color(p.dark ? 0xFF2A1517 : 0xFFFFF1F0),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: p.dark || _englishLight(context)
                      ? BloomGlyph(
                          detailGlyph(context, glyph),
                          size: 18,
                          color: p.dark ? null : p.brandText,
                        )
                      : null,
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(label, style: bbText(12, p.muted, line: 16)),
                      Text(
                        value,
                        style: bbText(14, p.text, weight: 700, line: 20),
                      ),
                    ],
                  ),
                ),
              ],
            ),
        ],
      ),
    );
  }
}

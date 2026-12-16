import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../commerce/cart_screen.dart';
import '../commerce/demo_cart.dart';

String detailBack(BuildContext context) => !BloomColors.of(context).dark
    ? bbCopy(context, 'order-details-ar-dark-back', 'cart-back')
    : bbCopy(context, 'order-details-ar-dark-back', 'orders-en-dark-back');

String detailGlyph(BuildContext context, String name) =>
    'order-details-${bbCopy(context, 'ar', 'en')}-dark-$name';

/// Shared reference order, Figma 278:492, 357:5365, 338:4608 and 342:5553.
class OrderDetailsScreen extends StatelessWidget {
  const OrderDetailsScreen({
    super.key,
    required this.preview,
    required this.cartPage,
    required this.cart,
    this.onTracking,
    this.returnToTracking = false,
    this.onHelp,
  });
  final bool preview, returnToTracking;
  final WidgetBuilder cartPage;
  final DemoCart cart;
  final WidgetBuilder? onTracking, onHelp;

  Future<void> _addAvailableItem(BuildContext context) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (_) => const _AddFromDemoOrder(),
    );
    if (confirmed != true || !context.mounted) return;
    cart.addPizza(defaultDemoMargherita);
    showBloomPage(context, cartPage);
  }

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final title = bbCopy(context, 'تفاصيل الطلب', 'Order details');
    final english = Directionality.of(context) == TextDirection.ltr;
    final backOnLeft = english;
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
                Positioned(
                  left: backOnLeft ? 20 : null,
                  right: backOnLeft ? null : 20,
                  child: DetailIcon(
                    label: bbCopy(context, 'رجوع', 'Back'),
                    glyph: detailBack(context),
                    ink: p.dark ? null : p.text,
                    flip: !english,
                    onTap: () => Navigator.of(context).maybePop(),
                  ),
                ),
                if (onHelp != null)
                  Positioned(
                    right: backOnLeft ? 20 : null,
                    left: backOnLeft ? null : 20,
                    child: DetailIcon(
                      label: help,
                      glyph: detailGlyph(context, 'help'),
                      ink: p.dark ? null : p.text,
                      onTap: () => showBloomPage(context, onHelp!),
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
                  _Status(
                    onTracking: onTracking,
                    returnToTracking: returnToTracking,
                  ),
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
                    label: bbCopy(
                      context,
                      'إضافة للسلة',
                      'Add from this order',
                    ),
                    glyph: 'undo',
                    color: p.background,
                    ink: p.brandText,
                    border: p.brand,
                    onTap: () => _addAvailableItem(context),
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

class _AddFromDemoOrder extends StatelessWidget {
  const _AddFromDemoOrder();

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final pizza = defaultDemoMargherita;
    return AlertDialog(
      scrollable: true,
      insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 22),
      constraints: const BoxConstraints(maxWidth: 460),
      backgroundColor: p.background,
      title: Text(
        bbCopy(context, 'إضافة من الطلب التجريبي', 'Add from demo order'),
        style: bbText(20, p.text, weight: 800, line: 28),
      ),
      content: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 14,
        children: [
          DecoratedBox(
            decoration: BoxDecoration(
              color: p.wash,
              borderRadius: BorderRadius.circular(15),
            ),
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Row(
                spacing: 10,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 3,
                      children: [
                        Text(
                          bbCopy(
                            context,
                            '١ × بيتزا مارغريتا',
                            '1 × Margherita Pizza',
                          ),
                          style: bbText(15, p.text, weight: 800, line: 22),
                        ),
                        Text(
                          en ? pizza.descriptionEn : pizza.descriptionAr,
                          style: bbText(13, p.secondary, line: 18),
                        ),
                      ],
                    ),
                  ),
                  CartAmount(pizza.unitPrice, color: p.brandText),
                ],
              ),
            ),
          ),
          Text(
            bbCopy(
              context,
              'باستا ألفريدو غير متاحة في القائمة الحالية ولن تُضاف.',
              'Pasta Alfredo isn’t in the demo menu and won’t be added.',
            ),
            style: bbText(14, p.secondary, line: 20),
          ),
          Text(
            bbCopy(
              context,
              'محتويات سلتك الحالية بتضل محفوظة. لن يتم إرسال طلب أو خصم أي مبلغ.',
              'Your existing cart items are kept. No order will be placed and you won’t be charged.',
            ),
            style: bbText(14, p.secondary, line: 20),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: Text(bbCopy(context, 'إلغاء', 'Cancel')),
        ),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: p.brand,
            foregroundColor: p.dark ? p.background : Colors.white,
          ),
          onPressed: () => Navigator.of(context).pop(true),
          child: Text(bbCopy(context, 'أضف إلى السلة', 'Add to cart')),
        ),
      ],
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
    this.flip = false,
  });
  final String label, glyph;
  final VoidCallback? onTap;
  final Color? fill, ink;
  final bool flip;
  @override
  Widget build(BuildContext context) => SizedBox.square(
    dimension: 44,
    child: BloomAction(
      label: label,
      onTap: onTap,
      color: fill ?? BloomColors.of(context).background,
      radius: 16,
      shadow: bbShadow,
      child: Center(
        child: BloomGlyph(glyph, size: 20, color: ink, flip: flip),
      ),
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
  const _Status({this.onTracking, required this.returnToTracking});
  final bool returnToTracking;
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
                  bbCopy(context, 'طلب تجريبي', 'Sample order'),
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
                    'مثال لطلب في مرحلة التوصيل. لا يوجد موعد وصول مباشر.',
                    'Example: out for delivery. No live arrival estimate.',
                  ),
                  style: bbText(12, p.secondary, line: 16),
                ),
              ],
            ),
          ),
          if (onTracking != null || returnToTracking)
            SizedBox(
              width: 120,
              child: _Link(
                label: bbCopy(context, 'معاينة التتبع', 'Preview tracking'),
                glyph: 'pin',
                color: p.brand,
                ink: Colors.white,
                target: onTracking,
                onTap: returnToTracking
                    ? () => Navigator.of(context).maybePop()
                    : null,
                height: 42,
                radius: 14,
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
    this.onTap,
    this.border,
    this.height = 48,
    this.radius = 16,
  });
  final String label, glyph;
  final Color color, ink;
  final Color? border;
  final WidgetBuilder? target;
  final VoidCallback? onTap;
  final double height, radius;
  @override
  Widget build(BuildContext context) => SizedBox(
    height: height,
    child: BloomAction(
      label: label,
      semanticContainer: true,
      color: color,
      border: border,
      radius: radius,
      onTap:
          onTap ??
          (target == null ? null : () => showBloomPage(context, target!)),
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
              BloomGlyph(
                detailGlyph(context, glyph),
                size: BloomColors.of(context).dark
                    ? 16
                    : (height == 32 ? 14 : 18),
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
                    Text(
                      price.toStringAsFixed(2),
                      style: bbText(14, p.text, weight: 700, line: 17),
                    ),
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
    if (p.dark) {
      return CartAmount(amount, color: ink, size: size, discount: discount);
    }
    return Row(
      spacing: 3,
      crossAxisAlignment: CrossAxisAlignment.baseline,
      textBaseline: TextBaseline.alphabetic,
      children: [
        Text(
          '${amount.toStringAsFixed(2)}${discount ? '-' : ''}',
          textDirection: TextDirection.ltr,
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
                  child: BloomGlyph(
                    detailGlyph(context, glyph),
                    size: 18,
                    color: p.dark ? null : p.brandText,
                  ),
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

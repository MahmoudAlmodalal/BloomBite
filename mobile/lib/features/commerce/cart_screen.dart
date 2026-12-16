import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../../design/bloom_status.dart';
import '../home/home_header.dart';
import 'cart_shell.dart';
import 'demo_cart.dart';

class CartScreen extends StatelessWidget {
  const CartScreen({
    super.key,
    required this.cart,
    required this.preview,
    this.onCheckout,
    this.onCoupons,
  });
  final DemoCart cart;
  final bool preview;
  final WidgetBuilder? onCheckout, onCoupons;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: cart,
    builder: (context, _) {
      final p = BloomColors.of(context);
      final en = Directionality.of(context) == TextDirection.ltr;
      if (cart.items.isEmpty) return _empty(context, p, en);
      return CartShell(
        preview: preview,
        title: bbCopy(context, 'السلة', 'Cart'),
        step: 1,
        action: bbCopy(context, 'متابعة الدفع', 'Continue to payment'),
        actionGlyph: 'next',
        onAction: onCheckout == null
            ? null
            : () => showBloomPage(context, onCheckout!),
        children: [
          for (final italiano in [true, false])
            if (cart.items.any((e) => e.dish.fromItaliano == italiano))
              _group(context, italiano, p, en),
          if (onCoupons != null)
            ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 68),
              child: BloomAction(
                color: p.background,
                border: p.border,
                onTap: () => showBloomPage(context, onCoupons!),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 10,
                  ),
                  child: Row(
                    spacing: 10,
                    children: [
                      Container(
                        width: 30,
                        height: 30,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: p.brand,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: BloomGlyph(
                          cartGlyph(context, 'coupon'),
                          size: 16,
                        ),
                      ),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          spacing: 2,
                          children: [
                            Text(
                              bbCopy(
                                context,
                                'عرض كوبونات تجريبية',
                                'View sample coupons',
                              ),
                              style: bbText(14, p.text, weight: 700, line: 20),
                            ),
                            Text(
                              bbCopy(
                                context,
                                'للمعاينة فقط، ما بتغيّر المجموع',
                                'Preview only. Cart total won’t change.',
                              ),
                              style: bbText(12, p.secondary, line: 16),
                            ),
                          ],
                        ),
                      ),
                      BloomGlyph(
                        cartGlyph(context, 'chevron'),
                        size: 18,
                        flip: en,
                        color: p.text,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          CartSummary(cart: cart),
        ],
      );
    },
  );

  Widget _empty(BuildContext context, BloomColors p, bool en) {
    void goHome() => Navigator.of(context).popUntil((route) => route.isFirst);
    final arDark = p.dark && !en;
    return BloomStatusPage(
      preview: preview,
      title: bbCopy(context, 'السلة', 'Cart'),
      heading: bbCopy(context, 'سلتك فاضية', 'Your cart is empty'),
      caption: bbCopy(
        context,
        'شكلك لسا ما اخترت أكلك. تصفّح المطاعم وأضف وجباتك المفضلة للسلة.',
        "Looks like you haven't picked anything yet. Browse restaurants and add your favorite meals.",
      ),
      glyph: arDark ? 'cart-dark-ar-bag' : 'empty-cart-bag',
      backGlyph: arDark ? 'cart-dark-ar-emptyBack' : 'empty-cart-back',
      extra: Padding(
        padding: const EdgeInsets.only(top: 24),
        child: SizedBox(
          width: 240,
          height: 52,
          child: BloomAction(
            color: p.brand,
            onTap: goHome,
            radius: 26,
            child: Center(
              child: Text(
                bbCopy(context, 'تصفّح المطاعم', 'Browse restaurants'),
                style: bbText(
                  16,
                  p.dark ? p.background : Colors.white,
                  weight: 700,
                  line: 22,
                ),
              ),
            ),
          ),
        ),
      ),
      footer: BloomNav(
        active: BloomTab.cart,
        preview: preview,
        onTab: (_) => goHome(),
        enabledTabs: const {BloomTab.home},
      ),
    );
  }

  Widget _group(BuildContext context, bool italiano, BloomColors p, bool en) {
    final compact = MediaQuery.sizeOf(context).width <= 330;
    final title = italiano
        ? bbCopy(context, 'مطعم إيطاليانو', 'Italiano Restaurant')
        : bbCopy(context, 'برجر هب', 'Burger Hub');
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.background,
        border: Border.all(color: p.border),
        borderRadius: BorderRadius.circular(22),
      ),
      child: Column(
        spacing: 12,
        children: [
          Row(
            spacing: 8,
            children: [
              Container(
                width: 46,
                height: 46,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: Color(italiano ? 0xFF8C141A : 0xFFDB2126),
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    BloomGlyph(
                      cartGlyph(context, italiano ? 'chef' : 'burger'),
                      size: 16,
                    ),
                    Text(
                      italiano ? 'Italiano' : 'Burger Hub',
                      style: bbText(
                        italiano ? 9 : 8,
                        Colors.white,
                        weight: 700,
                        line: 11,
                      ),
                    ),
                  ],
                ),
              ),
              Flexible(
                child: Text(
                  title,
                  style: bbText(17, p.text, weight: 700, line: 24),
                ),
              ),
              Container(
                width: 18,
                height: 18,
                alignment: Alignment.center,
                decoration: const BoxDecoration(
                  color: Color(0xFF1D4ED8),
                  shape: BoxShape.circle,
                ),
                child: BloomGlyph(cartGlyph(context, 'verified'), size: 11),
              ),
            ],
          ),
          for (final item in cart.items.where(
            (e) => e.dish.fromItaliano == italiano,
          ))
            Builder(
              builder: (context) {
                final name = item.dish.label(english: en);
                return Row(
                  spacing: 12,
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(14),
                      child: Image.asset(
                        item.dish.photo,
                        width: compact ? 64 : 76,
                        height: 70,
                        fit: BoxFit.cover,
                        excludeFromSemantics: true,
                      ),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        spacing: 3,
                        children: [
                          Text(
                            name,
                            style: bbText(17, p.text, weight: 700, line: 24),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                          Text(
                            item.description(
                              english:
                                  Directionality.of(context) ==
                                  TextDirection.ltr,
                            ),
                            style: bbText(12, p.muted, line: 16),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          CartAmount(
                            item.extended,
                            color: p.brandText,
                            size: 15,
                            englishLightSuffix: true,
                          ),
                          if (compact) _quantity(context, name, item, p),
                        ],
                      ),
                    ),
                    if (!compact) _quantity(context, name, item, p),
                  ],
                );
              },
            ),
        ],
      ),
    );
  }

  Widget _quantity(
    BuildContext context,
    String name,
    DemoLine item,
    BloomColors p,
  ) => Container(
    width: 75,
    height: 25,
    padding: const EdgeInsets.symmetric(horizontal: 5),
    decoration: BoxDecoration(
      color: p.wash,
      borderRadius: BorderRadius.circular(99),
    ),
    child: Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        _qty(context, name, item, 1),
        Flexible(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              '${item.quantity}',
              style: bbText(14, p.text, weight: 700, line: 17),
            ),
          ),
        ),
        _qty(context, name, item, -1),
      ],
    ),
  );

  Widget _qty(
    BuildContext context,
    String name,
    DemoLine item,
    int delta,
  ) => SizedBox(
    width: 20,
    height: 24,
    child: BloomAction(
      label: delta > 0
          ? bbCopy(context, 'زيادة كمية $name', 'Increase quantity of $name')
          : bbCopy(context, 'تقليل كمية $name', 'Decrease quantity of $name'),
      onTap: () => cart.change(item.id, delta),
      radius: 8,
      child: Center(
        child: BloomGlyph(
          cartGlyph(context, delta > 0 ? 'plus' : 'minus'),
          size: 16,
          color: BloomColors.of(context).brandText,
        ),
      ),
    ),
  );
}

class CartAmount extends StatelessWidget {
  const CartAmount(
    this.amount, {
    super.key,
    this.color,
    this.size = 14,
    this.discount = false,
    this.englishLightSuffix = false,
  });
  final int amount;
  final Color? color;
  final double size;
  final bool discount, englishLightSuffix;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final value = '${amount.toStringAsFixed(2)}${discount ? '-' : ''}';
    final style = bbText(size, color ?? p.text, weight: 700, line: size + 4);
    if (en && !p.dark && englishLightSuffix) {
      return Text.rich(
        TextSpan(
          text: value,
          children: [
            TextSpan(
              text: ' ₪',
              style: TextStyle(fontSize: size * .68),
            ),
          ],
        ),
        textDirection: TextDirection.ltr,
        style: style,
      );
    }
    return Text(
      en && p.dark ? '$value ₪' : '₪ $value',
      textDirection: TextDirection.ltr,
      style: style,
    );
  }
}

class CartSummary extends StatelessWidget {
  const CartSummary({super.key, required this.cart});
  final DemoCart cart;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final discount = p.dark ? const Color(0xFF6EE7A0) : const Color(0xFF15803D);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.background,
        border: Border.all(color: p.border),
        borderRadius: BorderRadius.circular(22),
        boxShadow: bbShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [
          Row(
            spacing: 8,
            children: [
              BloomGlyph(
                cartGlyph(context, 'summary'),
                size: 20,
                color: p.brand,
              ),
              Text(
                bbCopy(context, 'ملخص الطلب', 'Order summary'),
                style: bbText(17, p.text, weight: 700, line: 24),
              ),
            ],
          ),
          for (final (index, line) in [
            (bbCopy(context, 'مجموع الطلبات', 'Subtotal'), cart.subtotal),
            (bbCopy(context, 'رسوم التوصيل', 'Delivery fee'), cart.fee),
            (bbCopy(context, 'خصم تجريبي', 'Demo discount'), cart.discount),
          ].indexed)
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Row(
                  spacing: 6,
                  children: [
                    Text(line.$1, style: bbText(14, p.secondary, line: 20)),
                    if (index == 1)
                      BloomGlyph(cartGlyph(context, 'info'), size: 16),
                  ],
                ),
                CartAmount(
                  line.$2,
                  discount: index == 2,
                  englishLightSuffix: true,
                  color: index == 2 ? discount : null,
                ),
              ],
            ),
          Divider(height: 1, color: p.border),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    bbCopy(context, 'الإجمالي', 'Total'),
                    style: bbText(17, p.text, weight: 700, line: 24),
                  ),
                  Text(
                    bbCopy(
                      context,
                      'شامل ضريبة القيمة المضافة',
                      'VAT included',
                    ),
                    style: bbText(12, p.muted, line: 16),
                  ),
                ],
              ),
              CartAmount(
                cart.total,
                color: p.brandText,
                size: 20,
                englishLightSuffix: true,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

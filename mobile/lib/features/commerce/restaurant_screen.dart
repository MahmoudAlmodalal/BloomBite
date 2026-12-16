import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../home/home_feed.dart';
import 'cart_screen.dart';
import 'commerce_art.dart';
import 'demo_cart.dart';

const _menu = [
  (
    ar: 'رامن الدجاج',
    en: 'Chicken Ramen',
    arDesc: 'مرق غني، دجاج طري، بيض وبصل أخضر',
    enDesc: 'Rich broth, tender chicken, egg and green onion',
    price: 49,
    img: 'restaurant-ramen.png',
  ),
  (
    ar: 'رامن ميسو الحار',
    en: 'Spicy Miso Ramen',
    arDesc: 'نودلز بمرق الميسو الحار مع الذرة والخضار',
    enDesc: 'Noodles in spicy miso broth with corn and veggies',
    price: 35,
    img: null,
  ),
  (
    ar: 'جيوزا الدجاج',
    en: 'Chicken Gyoza',
    arDesc: '٦ قطع محمّرة تُقدّم مع صوص الصويا',
    enDesc: '6 pan-fried pieces served with soy sauce',
    price: 40,
    img: null,
  ),
  (
    ar: 'أجنحة دجاج مقرمشة',
    en: 'Crispy Chicken Wings',
    arDesc: '٦ قطع مقرمشة مع صوص حار خاص',
    enDesc: '6 crispy pieces with a special hot sauce',
    price: 18,
    img: 'restaurant-wings.jpg',
  ),
];

/// V4 Restaurant 180:808 / 357:3255 / 338:3057 / 342:3875.
class RestaurantScreen extends StatelessWidget {
  const RestaurantScreen({
    super.key,
    required this.preview,
    required this.cart,
    this.onCart,
    this.onAbout,
    this.onReviews,
  });
  final bool preview;
  final DemoCart cart;
  final WidgetBuilder? onCart, onAbout, onReviews;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final fg = p.dark ? p.background : Colors.white;
    Widget menuCard(int index) {
      final item = _menu[index];
      return DecoratedBox(
        decoration: BoxDecoration(
          color: p.background,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: p.border),
        ),
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            spacing: 12,
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(16),
                child: SizedBox.square(
                  dimension: MediaQuery.sizeOf(context).width <= 330 ? 72 : 96,
                  child: switch (item.img) {
                    final photo? => Image.asset(
                      '$homeArt$photo',
                      fit: BoxFit.cover,
                      excludeFromSemantics: true,
                    ),
                    null => ColoredBox(
                      color: p.elevated,
                      child: Icon(
                        Icons.restaurant_menu,
                        color: p.secondary,
                        size: 26,
                      ),
                    ),
                  },
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 4,
                  children: [
                    Text(
                      en ? item.en : item.ar,
                      style: bbText(17, p.text, weight: 700, line: 24),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    Text(
                      en ? item.enDesc : item.arDesc,
                      style: bbText(12, p.muted, line: 16),
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                    ),
                    CartAmount(item.price, color: p.brandText, size: 16),
                  ],
                ),
              ),
            ],
          ),
        ),
      );
    }

    return BloomPage(
      expansive: true,
      child: Stack(
        children: [
          Column(
            children: [
              Column(
                children: [
                  if (preview) const BloomPreviewStatus(),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 7),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        CommerceHeroButton(
                          group: 'restaurant',
                          glyph: 'back',
                          label: bbCopy(context, 'رجوع', 'Back'),
                          flip: en && !p.dark,
                          onTap: () => Navigator.of(context).maybePop(),
                        ),
                        Row(
                          textDirection: TextDirection.ltr,
                          spacing: 10,
                          children: [
                            CommerceHeroButton(
                              group: 'restaurant',
                              glyph: 'favorite',
                              label: bbCopy(context, 'المفضلة', 'Favorite'),
                            ),
                            CommerceHeroButton(
                              group: 'restaurant',
                              glyph: 'share',
                              label: bbCopy(context, 'مشاركة', 'Share'),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              Expanded(
                child: ListView(
                  padding: EdgeInsets.zero,
                  children: [
                    SizedBox(
                      height: preview ? 300 : 262,
                      child: const Stack(
                        fit: StackFit.expand,
                        children: [
                          BloomCrop(
                            '${homeArt}restaurant-ramen.png',
                            height: 300,
                          ),
                          Positioned(
                            top: 0,
                            right: 0,
                            left: 0,
                            height: 130,
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                gradient: LinearGradient(
                                  begin: Alignment.topCenter,
                                  end: Alignment.bottomCenter,
                                  colors: [
                                    Color(0x80000000),
                                    Colors.transparent,
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    Transform.translate(
                      offset: const Offset(0, -40),
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          color: p.background,
                          borderRadius: const BorderRadius.vertical(
                            top: Radius.circular(24),
                          ),
                        ),
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(20, 24, 20, 114),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            spacing: 16,
                            children: [
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                spacing: 2,
                                children: [
                                  Row(
                                    spacing: 4,
                                    children: [
                                      Expanded(
                                        child: Semantics(
                                          header: true,
                                          child: Text(
                                            bbCopy(
                                              context,
                                              'سامبورو رامن',
                                              'Samboro Ramen',
                                            ),
                                            style: bbText(
                                              24,
                                              p.text,
                                              weight: 800,
                                              line: 32,
                                            ),
                                          ),
                                        ),
                                      ),
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 2,
                                        ),
                                        decoration: BoxDecoration(
                                          color: p.wash,
                                          borderRadius: BorderRadius.circular(
                                            99,
                                          ),
                                        ),
                                        child: Text(
                                          bbCopy(context, 'تجريبي', 'Demo'),
                                          style: bbText(
                                            12,
                                            p.brandText,
                                            weight: 700,
                                            line: 16,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  Text(
                                    bbCopy(
                                      context,
                                      'ياباني • رامن • نودلز',
                                      'Japanese • Ramen • Noodles',
                                    ),
                                    style: bbText(14, p.muted, line: 20),
                                  ),
                                ],
                              ),
                              Align(
                                alignment: AlignmentDirectional.centerStart,
                                child: SizedBox(
                                  width: 155,
                                  height: 58,
                                  child: BloomAction(
                                    onTap: onReviews == null
                                        ? null
                                        : () => showBloomPage(
                                            context,
                                            onReviews!,
                                          ),
                                    radius: 16,
                                    color: p.elevated,
                                    child: _stat(
                                      'star',
                                      '4,7',
                                      bbCopy(
                                        context,
                                        'تقييمات تجريبية',
                                        'Sample reviews',
                                      ),
                                      p,
                                      review: true,
                                    ),
                                  ),
                                ),
                              ),
                              DecoratedBox(
                                decoration: BoxDecoration(
                                  color: p.wash,
                                  borderRadius: BorderRadius.circular(16),
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.all(14),
                                  child: Text(
                                    bbCopy(
                                      context,
                                      'معاينة القائمة فقط. الطلب من هذا المطعم غير متاح في النسخة التجريبية.',
                                      'Menu preview only. Ordering from this restaurant isn’t available in the demo.',
                                    ),
                                    style: bbText(
                                      14,
                                      p.text,
                                      weight: 700,
                                      line: 20,
                                    ),
                                  ),
                                ),
                              ),
                              Row(
                                spacing: 4,
                                children: [
                                  _tab(
                                    context,
                                    bbCopy(context, 'قائمة الطعام', 'Menu'),
                                    active: true,
                                  ),
                                  _tab(
                                    context,
                                    bbCopy(context, 'التقييمات', 'Reviews'),
                                    target: onReviews,
                                  ),
                                  _tab(
                                    context,
                                    bbCopy(context, 'عن المطعم', 'About'),
                                    target: onAbout,
                                  ),
                                ],
                              ),
                              if (BloomPage.desktop(
                                MediaQuery.sizeOf(context).width,
                              ))
                                LayoutBuilder(
                                  builder: (context, constraints) {
                                    const columns = 2;
                                    return Wrap(
                                      key: const ValueKey(
                                        'desktop-restaurant-menu',
                                      ),
                                      spacing: 16,
                                      runSpacing: 16,
                                      children: [
                                        for (var i = 0; i < _menu.length; i++)
                                          SizedBox(
                                            width:
                                                (constraints.maxWidth -
                                                    16 * (columns - 1)) /
                                                columns,
                                            child: menuCard(i),
                                          ),
                                      ],
                                    );
                                  },
                                )
                              else
                                for (var i = 0; i < _menu.length; i++)
                                  menuCard(i),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (onCart != null)
            Align(
              alignment: Alignment.bottomCenter,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 560),
                child: ListenableBuilder(
                  listenable: cart,
                  builder: (context, _) => Container(
                    key: const ValueKey('restaurant-cart-dock'),
                    height:
                        preview &&
                            !BloomPage.desktop(MediaQuery.sizeOf(context).width)
                        ? 99
                        : 78,
                    color: p.background,
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                    child: Stack(
                      children: [
                        SizedBox(
                          height: 58,
                          child: BloomAction(
                            color: p.brand,
                            shadow: bbBrandShadow,
                            onTap: () => showBloomPage(context, onCart!),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                              ),
                              child: Row(
                                spacing: 10,
                                children: [
                                  Container(
                                    width: 38,
                                    height: 38,
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      color: p.dark
                                          ? p.background
                                          : const Color(0x33FFFFFF),
                                      shape: BoxShape.circle,
                                    ),
                                    child: Icon(
                                      Icons.shopping_bag_outlined,
                                      size: 20,
                                      color: p.dark ? p.text : Colors.white,
                                    ),
                                  ),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      mainAxisAlignment:
                                          MainAxisAlignment.center,
                                      children: [
                                        Text(
                                          bbCopy(
                                            context,
                                            'عرض السلة',
                                            'View cart',
                                          ),
                                          style: bbText(
                                            16,
                                            fg,
                                            weight: 700,
                                            line: 22,
                                          ),
                                        ),
                                        Text(
                                          cart.count == 0
                                              ? bbCopy(
                                                  context,
                                                  'السلة فارغة',
                                                  'Cart is empty',
                                                )
                                              : bbCopy(
                                                  context,
                                                  'الكمية: ${cart.count}',
                                                  'Quantity: ${cart.count}',
                                                ),
                                          style: bbText(12, fg, line: 16),
                                        ),
                                      ],
                                    ),
                                  ),
                                  if (cart.count > 0)
                                    CartAmount(cart.total, color: fg, size: 18),
                                ],
                              ),
                            ),
                          ),
                        ),
                        if (preview)
                          const Positioned.fill(child: BloomHomeIndicator()),
                      ],
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _tab(
    BuildContext context,
    String name, {
    WidgetBuilder? target,
    bool active = false,
  }) {
    final p = BloomColors.of(context);
    return Expanded(
      child: BloomAction(
        onTap: target == null ? null : () => showBloomPage(context, target),
        radius: 0,
        selected: active,
        child: Container(
          alignment: Alignment.center,
          height: 33,
          decoration: BoxDecoration(
            border: Border(
              bottom: BorderSide(
                color: active ? p.brand : p.border,
                width: active ? 3 : 2,
              ),
            ),
          ),
          child: Text(
            name,
            style: bbText(
              14,
              active ? p.brandText : p.muted,
              weight: active ? 700 : 400,
              line: 20,
            ),
          ),
        ),
      ),
    );
  }

  Widget _stat(
    String glyph,
    String value,
    String label,
    BloomColors p, {
    bool review = false,
  }) => Column(
    mainAxisAlignment: MainAxisAlignment.center,
    children: [
      Row(
        mainAxisAlignment: MainAxisAlignment.center,
        spacing: 4,
        children: [
          CommerceGlyph('restaurant', glyph, size: 16),
          Text(value, style: bbText(14, p.text, weight: 700, line: 20)),
        ],
      ),
      Row(
        mainAxisAlignment: MainAxisAlignment.center,
        spacing: 2,
        children: [
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: bbText(12, review ? p.brandText : p.muted, line: 16),
            ),
          ),
          if (review)
            const CommerceGlyph('restaurant', 'reviewArrow', size: 12),
        ],
      ),
    ],
  );
}

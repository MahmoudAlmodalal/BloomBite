import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../home/home_feed.dart';
import 'commerce_art.dart';

const _menu = [
  (
    ar: 'رامن الدجاج',
    en: 'Chicken Ramen',
    arDesc: 'مرق غني، دجاج طري، بيض وبصل أخضر',
    enDesc: 'Rich broth, tender chicken, egg and green onion',
    price: 49,
    img: 'kitchen-mohammad.jpg',
  ),
  (
    ar: 'رامن ميسو الحار',
    en: 'Spicy Miso Ramen',
    arDesc: 'نودلز بمرق الميسو الحار مع الذرة والخضار',
    enDesc: 'Noodles in spicy miso broth with corn and veggies',
    price: 35,
    img: 'offer-pizza.jpg',
  ),
  (
    ar: 'جيوزا الدجاج',
    en: 'Chicken Gyoza',
    arDesc: '٦ قطع محمّرة تُقدّم مع صوص الصويا',
    enDesc: '6 pan-fried pieces served with soy sauce',
    price: 40,
    img: 'kitchen-souad.jpg',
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
    this.onProduct,
    this.onCart,
    this.onAbout,
    this.onReviews,
  });
  final bool preview;
  final WidgetBuilder? onProduct, onCart, onAbout, onReviews;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final fg = p.dark ? p.background : Colors.white;
    final openProduct = onProduct == null
        ? null
        : () => showBloomPage(context, onProduct!);
    final categories = en
        ? ['Most ordered', 'Ramen', 'Noodles', 'Appetizers', 'Drinks']
        : ['الأكثر طلباً', 'رامن', 'نودلز', 'مقبلات', 'مشروبات'];
    return BloomPage(
      child: Stack(
        children: [
          ListView(
            padding: EdgeInsets.zero,
            children: [
              SizedBox(
                height: preview ? 300 : 262,
                child: const Stack(
                  fit: StackFit.expand,
                  children: [
                    BloomCrop('${homeArt}restaurant-ramen.png', height: 300),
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
                            colors: [Color(0x80000000), Colors.transparent],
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
                                    color: p.dark
                                        ? const Color(0xFF0F2A1C)
                                        : const Color(0xFFF0FDF4),
                                    borderRadius: BorderRadius.circular(99),
                                  ),
                                  child: Text(
                                    bbCopy(context, 'مفتوح الآن', 'Open now'),
                                    style: bbText(
                                      12,
                                      p.dark
                                          ? const Color(0xFF6EE7A0)
                                          : const Color(0xFF15803D),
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
                                'ياباني • رامن • نودلز . 1,2 كم',
                                'Japanese • Ramen • Noodles  ·  1.2 km',
                              ),
                              style: bbText(14, p.muted, line: 20),
                            ),
                          ],
                        ),
                        Container(
                          height: 60,
                          padding: const EdgeInsets.symmetric(horizontal: 12),
                          decoration: BoxDecoration(
                            color: p.elevated,
                            borderRadius: BorderRadius.circular(20),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: BloomAction(
                                  onTap: onReviews == null
                                      ? null
                                      : () =>
                                            showBloomPage(context, onReviews!),
                                  radius: 12,
                                  child: _stat(
                                    'star',
                                    '4,7',
                                    bbCopy(
                                      context,
                                      '٣٫٢ ألف تقييم',
                                      '3.2K reviews',
                                    ),
                                    p,
                                    review: true,
                                  ),
                                ),
                              ),
                              Container(width: 1, height: 28, color: p.border),
                              Expanded(
                                child: _stat(
                                  'clock',
                                  '30-20',
                                  bbCopy(context, 'دقيقة', 'min'),
                                  p,
                                ),
                              ),
                              Container(width: 1, height: 28, color: p.border),
                              Expanded(
                                child: _stat(
                                  'delivery',
                                  bbCopy(context, 'مجاني', 'Free'),
                                  bbCopy(context, 'التوصيل', 'Delivery'),
                                  p,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Container(
                          height: 56,
                          padding: const EdgeInsets.symmetric(horizontal: 14),
                          decoration: BoxDecoration(
                            color: p.wash,
                            borderRadius: BorderRadius.circular(16),
                          ),
                          child: Row(
                            spacing: 12,
                            children: [
                              Container(
                                width: 32,
                                height: 32,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: p.brand,
                                  shape: BoxShape.circle,
                                ),
                                child: const CommerceGlyph(
                                  'restaurant',
                                  'percent',
                                  size: 16,
                                ),
                              ),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    Text(
                                      bbCopy(
                                        context,
                                        'خصم 40٪ على طلبك',
                                        '40% off your order',
                                      ),
                                      style: bbText(
                                        14,
                                        p.brandText,
                                        weight: 700,
                                        line: 20,
                                      ),
                                    ),
                                    Text(
                                      bbCopy(
                                        context,
                                        'حتى 30 ₪ • استخدم كود BLOOM40',
                                        'Up to ₪30 • Use code BLOOM40',
                                      ),
                                      style: bbText(12, p.secondary, line: 16),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ],
                                ),
                              ),
                              CommerceGlyph(
                                'restaurant',
                                'offerArrow',
                                size: 18,
                                flip: en && !p.dark,
                              ),
                            ],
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
                        SizedBox(
                          height: 36,
                          child: ListView.separated(
                            scrollDirection: Axis.horizontal,
                            itemCount: categories.length,
                            separatorBuilder: (_, _) =>
                                const SizedBox(width: 8),
                            itemBuilder: (context, i) => Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 14,
                              ),
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: i == 0 ? p.brand : p.elevated,
                                border: Border.all(
                                  color: i == 0 ? p.brand : p.border,
                                ),
                                borderRadius: BorderRadius.circular(99),
                              ),
                              child: Text(
                                categories[i],
                                style: bbText(
                                  14,
                                  i == 0 ? fg : p.secondary,
                                  weight: 700,
                                  line: 20,
                                ),
                              ),
                            ),
                          ),
                        ),
                        for (final (index, item) in _menu.indexed)
                          BloomAction(
                            onTap: openProduct,
                            radius: 20,
                            color: p.background,
                            border: p.border,
                            child: Padding(
                              padding: const EdgeInsets.all(12),
                              child: Row(
                                spacing: 12,
                                children: [
                                  SizedBox.square(
                                    dimension: 96,
                                    child: Stack(
                                      fit: StackFit.expand,
                                      children: [
                                        ClipRRect(
                                          borderRadius: BorderRadius.circular(
                                            16,
                                          ),
                                          child: BloomCrop(
                                            '$homeArt${item.img}',
                                            height: 96,
                                          ),
                                        ),
                                        if (index == (!en && p.dark ? 2 : 0))
                                          Positioned(
                                            left: 3,
                                            right: 3,
                                            bottom: 8,
                                            child: Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                    horizontal: 4,
                                                    vertical: 2,
                                                  ),
                                              decoration: BoxDecoration(
                                                color: p.brand,
                                                borderRadius:
                                                    BorderRadius.circular(99),
                                              ),
                                              child: FittedBox(
                                                fit: BoxFit.scaleDown,
                                                child: Row(
                                                  mainAxisSize:
                                                      MainAxisSize.min,
                                                  spacing: 2,
                                                  children: [
                                                    const CommerceGlyph(
                                                      'restaurant',
                                                      'flame',
                                                      size: 12,
                                                    ),
                                                    Text(
                                                      bbCopy(
                                                        context,
                                                        'الأكثر طلباً',
                                                        'Most ordered',
                                                      ),
                                                      style: bbText(
                                                        12,
                                                        fg,
                                                        weight: 700,
                                                        line: 16,
                                                      ),
                                                    ),
                                                  ],
                                                ),
                                              ),
                                            ),
                                          ),
                                      ],
                                    ),
                                  ),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      spacing: 4,
                                      children: [
                                        Text(
                                          en ? item.en : item.ar,
                                          style: bbText(
                                            17,
                                            p.text,
                                            weight: 700,
                                            line: 24,
                                          ),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                        Text(
                                          en ? item.enDesc : item.arDesc,
                                          style: bbText(12, p.muted, line: 16),
                                          maxLines: en && index < 2 ? 2 : 1,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                        Row(
                                          mainAxisAlignment:
                                              MainAxisAlignment.spaceBetween,
                                          children: [
                                            Text(
                                              en
                                                  ? '₪${item.price}'
                                                  : '${item.price} ₪',
                                              textDirection: TextDirection.ltr,
                                              style: bbText(
                                                16,
                                                p.brandText,
                                                weight: 700,
                                                line: 22,
                                              ),
                                            ),
                                            Container(
                                              width: 34,
                                              height: 34,
                                              alignment: Alignment.center,
                                              decoration: BoxDecoration(
                                                color: p.brand,
                                                borderRadius:
                                                    BorderRadius.circular(12),
                                              ),
                                              child: const CommerceGlyph(
                                                'restaurant',
                                                'add',
                                                size: 18,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
          Positioned(
            left: 0,
            right: 0,
            top: 0,
            child: Column(
              children: [
                if (preview)
                  BloomPreviewStatus(ink: p.dark ? p.background : Colors.white),
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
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
                          CommerceHeroButton(
                            group: 'restaurant',
                            glyph: 'search',
                            label: bbCopy(
                              context,
                              'بحث في القائمة',
                              'Search menu',
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: Container(
              height: preview ? 99 : 73,
              color: p.background,
              padding: const EdgeInsets.fromLTRB(17, 8, 14, 0),
              child: Stack(
                children: [
                  SizedBox(
                    height: 58,
                    child: BloomAction(
                      color: p.brand,
                      shadow: bbBrandShadow,
                      onTap: onCart == null
                          ? null
                          : () => showBloomPage(context, onCart!),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 6,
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
                              child: const CommerceGlyph(
                                'restaurant',
                                'bag',
                                size: 20,
                              ),
                            ),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Text(
                                    bbCopy(context, 'عرض السلة', 'View cart'),
                                    style: bbText(
                                      16,
                                      fg,
                                      weight: 700,
                                      line: 22,
                                    ),
                                  ),
                                  Text(
                                    bbCopy(
                                      context,
                                      '3 أصناف • توصيل مجاني',
                                      '3 items • Free delivery',
                                    ),
                                    style: bbText(12, fg, line: 16),
                                  ),
                                ],
                              ),
                            ),
                            Text(
                              bbCopy(context, '114 ₪', '₪114'),
                              textDirection: TextDirection.ltr,
                              style: bbText(20, fg, weight: 700, line: 22),
                            ),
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

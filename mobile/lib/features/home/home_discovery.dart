import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import 'home_feed.dart';

class DecideForMe extends StatelessWidget {
  const DecideForMe({super.key, this.onTap});
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final text = p.dark ? p.background : Colors.white;
    return BloomAction(
      color: p.brand,
      shadow: bbBrandShadow,
      radius: 24,
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          spacing: 12,
          children: [
            Container(
              width: 64,
              height: 64,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: p.wash, shape: BoxShape.circle),
              child: Image.asset(
                '${homeArt}decide-combo.png',
                width: 60,
                height: 60,
                excludeFromSemantics: true,
              ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 2,
                children: [
                  Text(
                    bbCopy(
                      context,
                      'مش عارف شو تاكل؟',
                      'Not sure what to eat?',
                    ),
                    style: bbText(17, text, weight: 700, line: 24),
                  ),
                  Text(
                    bbCopy(
                      context,
                      'خلّينا نختار عنك حسب مزاجك وميزانيتك',
                      'Let us pick for you based on your mood and budget',
                    ),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: bbText(12, text, line: 16),
                  ),
                ],
              ),
            ),
            Container(
              width: 34,
              height: 34,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: p.background,
                shape: BoxShape.circle,
              ),
              child: BloomGlyph(
                'discovery-decideChevron',
                size: 18,
                color: p.brand,
                flip: Directionality.of(context) == TextDirection.ltr,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

const _kitchens = [
  (
    id: 'mohammad',
    ar: 'مطبخ أم محمد',
    en: "Um Mohammad's Kitchen",
    arMenu: 'مقلوبة • مكرونة بالفرن',
    enMenu: 'Maqluba • Baked Pasta',
    arRating: '٤٫٩ (٢١٠)',
    enRating: '4.9 (210)',
    enWidth: 183.0,
  ),
  (
    id: 'souad',
    ar: 'مطبخ خالتي سعاد',
    en: "Auntie Suad's Kitchen",
    arMenu: 'شاورما بيتي • مسخّن رول',
    enMenu: 'Home Shawarma • Musakhan Roll',
    arRating: '٤٫٨ (١٥٦)',
    enRating: '4.8 (156)',
    enWidth: 192.0,
  ),
  (
    id: 'grandma',
    ar: 'بيت الجدة',
    en: "Grandma's House",
    arMenu: 'كبسة دجاج • منسف',
    enMenu: 'Chicken Kabsa • Mansaf',
    arRating: '٤٫٧ (٩٨)',
    enRating: '4.7 (98)',
    enWidth: 176.0,
  ),
];

class HomeKitchens extends StatelessWidget {
  const HomeKitchens({super.key, this.onRestaurant});
  final VoidCallback? onRestaurant;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 12,
      children: [
        _DiscoveryHeader(
          title: bbCopy(context, 'مطابخ من الحي', 'Home kitchens'),
          subtitle: bbCopy(
            context,
            'أكل بيتي متل أكل إمك',
            "Home-cooked, just like mom's",
          ),
          icon: 'kitchen',
        ),
        SizedBox(
          height: 176,
          child: ListView(
            scrollDirection: Axis.horizontal,
            children: [
              for (final k in _kitchens)
                Padding(
                  padding: const EdgeInsetsDirectional.only(end: 12),
                  child: SizedBox(
                    width: en ? k.enWidth : 176,
                    child: BloomAction(
                      onTap: onRestaurant,
                      color: p.background,
                      shadow: bbShadow,
                      radius: 24,
                      child: Padding(
                        padding: const EdgeInsets.all(8),
                        child: Column(
                          spacing: 6,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            ClipRRect(
                              borderRadius: BorderRadius.circular(20),
                              child: SizedBox(
                                width: 160,
                                child: BloomCrop(
                                  '${homeArt}kitchen-${k.id}.jpg',
                                  height: 90,
                                ),
                              ),
                            ),
                            Text(
                              en ? k.en : k.ar,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: bbText(14, p.text, weight: 700, line: 20),
                            ),
                            Text(
                              en ? k.enMenu : k.arMenu,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: bbText(12, p.muted, line: 16),
                            ),
                            Row(
                              spacing: 4,
                              children: [
                                const BloomGlyph('discovery-rating', size: 12),
                                Text(
                                  en ? k.enRating : k.arRating,
                                  style: bbText(12, p.secondary, line: 16),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

const _filters = [
  ('free', 'توصيل مجاني', 'Free delivery'),
  ('offers', 'عروض', 'Offers'),
  ('topRated', 'الأعلى تقييمًا', 'Top rated'),
  ('speed', 'أقل من ٢٠ د', 'Under 20 min'),
  ('new', 'جديد', 'New'),
];

const _restaurants = [
  (
    image: 'restaurant-ramen.png',
    ar: 'رامن هاوس',
    en: 'Ramen House',
    arDiscount: 'خصم ٢٠٪',
    enDiscount: '20% OFF',
    arTime: '٢٥-٣٥ د',
    enTime: '25-35 min',
    rating: '4.8',
    count: '(2.3k)',
    arMeta: r'آسيوي • ياباني • $$',
    enMeta: r'Asian • Japanese • $$',
    arMin: 'أقل طلب 25 ₪',
    enMin: 'Min. order ₪25',
    free: true,
  ),
  (
    image: 'restaurant-wings.jpg',
    ar: 'كرسبي وينغز',
    en: 'Crispy Wings',
    arDiscount: '',
    enDiscount: '',
    arTime: '٢٠-٣٠ د',
    enTime: '20-30 min',
    rating: '4.6',
    count: '(1.1k)',
    arMeta: r'دجاج • وجبات سريعة • $',
    enMeta: r'Chicken • Fast food • $',
    arMin: 'أقل طلب ٣٠ ₪',
    enMin: 'Min. order ₪30',
    free: false,
  ),
  (
    image: 'restaurant-green-bowl.png',
    ar: 'جرين بول',
    en: 'Green Bowl',
    arDiscount: 'اشترِ ١ واحصل ١',
    enDiscount: 'Buy 1 Get 1',
    arTime: '٣٠-٤٠ د',
    enTime: '30-40 min',
    rating: '4.7',
    count: '(860)',
    arMeta: r'صحي • سلطات • $$',
    enMeta: r'Healthy • Salads • $$',
    arMin: 'أقل طلب ٣٥ ₪',
    enMin: 'Min. order ₪35',
    free: true,
  ),
];

class HomeRestaurants extends StatelessWidget {
  const HomeRestaurants({super.key, this.onRestaurant});
  final VoidCallback? onRestaurant;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        _DiscoveryHeader(
          title: bbCopy(context, 'كل المطاعم', 'All restaurants'),
          subtitle: bbCopy(
            context,
            '١٢٨ مطعم بيوصل لعندك',
            '128 restaurants deliver to you',
          ),
          icon: 'store',
        ),
        SizedBox(
          height: 34,
          child: ListView(
            scrollDirection: Axis.horizontal,
            children: [
              for (final (id, ar, enLabel) in _filters)
                Padding(
                  padding: const EdgeInsetsDirectional.only(end: 8),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    decoration: BoxDecoration(
                      color: p.background,
                      border: Border.all(color: p.border),
                      borderRadius: BorderRadius.circular(99),
                    ),
                    child: Row(
                      spacing: 6,
                      children: [
                        BloomGlyph('discovery-$id', size: 14),
                        Text(
                          en ? enLabel : ar,
                          style: bbText(12, p.text, weight: 700, line: 16),
                        ),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        ),
        for (final r in _restaurants)
          BloomAction(
            onTap: onRestaurant,
            radius: 20,
            child: Column(
              spacing: 8,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(20),
                  child: SizedBox(
                    height: 160,
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        BloomCrop('$homeArt${r.image}', height: 160),
                        if (r.arDiscount.isNotEmpty)
                          PositionedDirectional(
                            start: 12,
                            top: 12,
                            child: _Chip(
                              text: en ? r.enDiscount : r.arDiscount,
                              fill: p.brand,
                              color: Colors.white,
                              icon: 'discovery-discount',
                            ),
                          ),
                        PositionedDirectional(
                          end: 12,
                          top: 12,
                          child: Container(
                            width: 34,
                            height: 34,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: p.background,
                              shape: BoxShape.circle,
                            ),
                            child: BloomGlyph(
                              r.image.contains('ramen')
                                  ? 'discovery-favorite'
                                  : 'discovery-notFavorite',
                              size: 16,
                              color: r.image.contains('ramen') ? null : p.text,
                            ),
                          ),
                        ),
                        PositionedDirectional(
                          end: 12,
                          bottom: 12,
                          child: _Chip(
                            text: en ? r.enTime : r.arTime,
                            fill: p.background,
                            color: p.text,
                            icon: 'discovery-time',
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      en ? r.en : r.ar,
                      style: bbText(17, p.text, weight: 700, line: 24),
                    ),
                    _Chip(
                      text: '${r.rating} ${r.count}',
                      icon: 'discovery-rating',
                      color: p.text,
                      fill: p.dark
                          ? const Color(0xFF2A2011)
                          : const Color(0xFFFFFBEB),
                    ),
                  ],
                ),
                Text(
                  en ? r.enMeta : r.arMeta,
                  style: bbText(12, p.muted, line: 16),
                ),
                Row(
                  spacing: 8,
                  children: [
                    Text(
                      en ? r.enMin : r.arMin,
                      style: bbText(12, p.muted, line: 16),
                    ),
                    _Chip(
                      text: r.free
                          ? bbCopy(context, 'توصيل مجاني', 'Free delivery')
                          : bbCopy(context, '٧ ₪', '₪7'),
                      icon: r.free ? 'discovery-freeFee' : 'discovery-paidFee',
                      fill: r.free
                          ? (p.dark
                                ? const Color(0xFF0F2A1C)
                                : const Color(0xFFF0FDF4))
                          : p.elevated,
                      color: r.free
                          ? (p.dark
                                ? const Color(0xFF6EE7A0)
                                : const Color(0xFF15803D))
                          : p.secondary,
                    ),
                  ],
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip({
    required this.text,
    required this.fill,
    required this.color,
    required this.icon,
  });
  final String text, icon;
  final Color fill, color;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
    decoration: BoxDecoration(
      color: fill,
      borderRadius: BorderRadius.circular(99),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      spacing: 4,
      children: [
        BloomGlyph(icon, size: 12),
        Text(text, style: bbText(12, color, line: 16)),
      ],
    ),
  );
}

class _DiscoveryHeader extends StatelessWidget {
  const _DiscoveryHeader({
    required this.title,
    required this.subtitle,
    required this.icon,
  });
  final String title, subtitle, icon;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    return Row(
      spacing: 10,
      children: [
        Container(
          width: 42,
          height: 42,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: p.wash,
            borderRadius: BorderRadius.circular(16),
          ),
          child: BloomGlyph('discovery-$icon', size: 22, color: p.brand),
        ),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 2,
            children: [
              Semantics(
                header: true,
                child: Text(
                  title,
                  style: bbText(24, p.text, weight: 800, line: 32),
                ),
              ),
              Text(subtitle, style: bbText(12, p.muted, line: 16)),
            ],
          ),
        ),
        BloomAction(
          color: p.wash,
          radius: 99,
          child: SizedBox(
            width: en ? 91 : 112,
            height: 36,
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              spacing: 4,
              children: [
                Text(
                  bbCopy(context, 'عرض الكل', 'See all'),
                  style: bbText(14, p.brandText, weight: 700, line: 20),
                ),
                BloomGlyph('back', size: 16, color: p.brandText, flip: en),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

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
    enWidth: 183.0,
  ),
  (
    id: 'souad',
    ar: 'مطبخ خالتي سعاد',
    en: "Auntie Suad's Kitchen",
    arMenu: 'شاورما بيتي • مسخّن رول',
    enMenu: 'Home Shawarma • Musakhan Roll',
    enWidth: 192.0,
  ),
  (
    id: 'grandma',
    ar: 'بيت الجدة',
    en: "Grandma's House",
    arMenu: 'كبسة دجاج • منسف',
    enMenu: 'Chicken Kabsa • Mansaf',
    enWidth: 176.0,
  ),
];

class HomeKitchens extends StatelessWidget {
  const HomeKitchens({super.key});

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final desktop = MediaQuery.sizeOf(context).width >= 1024;
    Widget kitchen(int i) {
      final k = _kitchens[i];
      return DecoratedBox(
        decoration: BoxDecoration(
          color: p.background,
          boxShadow: bbShadow,
          borderRadius: BorderRadius.circular(24),
        ),
        child: Padding(
          padding: const EdgeInsets.all(8),
          child: Column(
            spacing: 6,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(20),
                child: SizedBox(
                  width: desktop ? double.infinity : 160,
                  child: BloomCrop(
                    '${homeArt}kitchen-${k.id}.jpg',
                    height: desktop ? 148 : 90,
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
              Text(
                bbCopy(context, 'معاينة فقط', 'Preview only'),
                style: bbText(12, p.secondary, line: 16),
              ),
            ],
          ),
        ),
      );
    }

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
        if (desktop)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 16,
            children: [
              for (var i = 0; i < _kitchens.length; i++)
                Expanded(child: kitchen(i)),
            ],
          )
        else
          SizedBox(
            height: 176,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                for (var i = 0; i < _kitchens.length; i++)
                  Padding(
                    padding: const EdgeInsetsDirectional.only(end: 12),
                    child: SizedBox(
                      width: en ? _kitchens[i].enWidth : 176,
                      child: kitchen(i),
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }
}

const _restaurants = [
  (
    image: 'restaurant-ramen.png',
    ar: 'سامبورو رامن',
    en: 'Samboro Ramen',
    rating: '4.8',
    count: '(2.3k)',
    arMeta: r'آسيوي • ياباني • $$',
    enMeta: r'Asian • Japanese • $$',
  ),
  (
    image: 'restaurant-wings.jpg',
    ar: 'كرسبي وينغز',
    en: 'Crispy Wings',
    rating: '4.6',
    count: '(1.1k)',
    arMeta: r'دجاج • وجبات سريعة • $',
    enMeta: r'Chicken • Fast food • $',
  ),
  (
    image: 'restaurant-green-bowl.png',
    ar: 'جرين بول',
    en: 'Green Bowl',
    rating: '4.7',
    count: '(860)',
    arMeta: r'صحي • سلطات • $$',
    enMeta: r'Healthy • Salads • $$',
  ),
];

class HomeRestaurants extends StatelessWidget {
  const HomeRestaurants({super.key, this.onRestaurant});
  final VoidCallback? onRestaurant;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final desktop = MediaQuery.sizeOf(context).width >= 1024;
    final imageHeight = desktop ? 194.0 : 160.0;
    Widget restaurant(int i) {
      final r = _restaurants[i];
      final action = i == 0 ? onRestaurant : null;
      final menu = bbCopy(context, 'عرض القائمة التجريبية', 'View demo menu');
      final content = Column(
        spacing: 8,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(20),
            child: SizedBox(
              height: imageHeight,
              child: BloomCrop('$homeArt${r.image}', height: imageHeight),
            ),
          ),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Flexible(
                child: Text(
                  en ? r.en : r.ar,
                  style: bbText(17, p.text, weight: 700, line: 24),
                ),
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
          Text(en ? r.enMeta : r.arMeta, style: bbText(12, p.muted, line: 16)),
          Text(
            action != null
                ? menu
                : bbCopy(context, 'معاينة فقط', 'Preview only'),
            style: bbText(
              13,
              action != null ? p.brandText : p.secondary,
              weight: 700,
              line: 18,
            ),
          ),
        ],
      );
      return action == null
          ? content
          : Semantics(
              container: true,
              child: BloomAction(
                onTap: action,
                label: '${en ? r.en : r.ar}, $menu',
                radius: 20,
                child: content,
              ),
            );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        _DiscoveryHeader(
          title: bbCopy(context, 'معاينة المطاعم', 'Restaurant previews'),
          subtitle: bbCopy(
            context,
            'قوائم تجريبية، بدون توصيل فعلي',
            'Sample listings, not live delivery',
          ),
          icon: 'store',
        ),
        if (desktop)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 16,
            children: [
              for (var i = 0; i < _restaurants.length; i++)
                Expanded(child: restaurant(i)),
            ],
          )
        else
          for (var i = 0; i < _restaurants.length; i++) restaurant(i),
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
      ],
    );
  }
}

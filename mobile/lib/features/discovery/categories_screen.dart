import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../home/home_feed.dart';

const _art = 'assets/figma/categories/';
const _items = [
  (
    ar: 'البيتزا',
    en: 'Pizza',
    count: 210,
    photo: '${homeArt}offer-pizza.jpg',
    icon: 'pizza',
    top: 66.0,
  ),
  (
    ar: 'البرجر',
    en: 'Burgers',
    count: 180,
    photo: '${homeArt}popular-burger.jpg',
    icon: 'burger',
    top: 67.0,
  ),
  (
    ar: 'وجبات رئيسية',
    en: 'Main dishes',
    count: 320,
    photo: '${homeArt}kitchen-grandma.jpg',
    icon: 'drum',
    top: 64.0,
  ),
  (
    ar: 'أكلات عربية',
    en: 'Arabic food',
    count: 160,
    photo: '${_art}arabic-meals.jpg',
    icon: 'leaf',
    top: 66.0,
  ),
  (
    ar: 'مكرونة ونودلز',
    en: 'Pasta & Noodles',
    count: 95,
    photo: '${homeArt}popular-pasta.jpg',
    icon: 'noodle',
    top: 64.0,
  ),
  (
    ar: 'سلطات صحية',
    en: 'Healthy salads',
    count: 85,
    photo: '${homeArt}restaurant-green-bowl.png',
    icon: 'bowl',
    top: 58.0,
  ),
  (
    ar: 'حلويات',
    en: 'Desserts',
    count: 150,
    photo: '${_art}dessert.jpg',
    icon: 'cake',
    top: 72.0,
  ),
  (
    ar: 'مشروبات',
    en: 'Drinks',
    count: 120,
    photo: '${_art}drinks.jpg',
    icon: 'cup',
    top: 70.0,
  ),
  (
    ar: 'مقبلات',
    en: 'Appetizers',
    count: 110,
    photo: '${_art}starters.jpg',
    icon: 'taco',
    top: 72.0,
  ),
];

class CategoriesScreen extends StatelessWidget {
  const CategoriesScreen({
    super.key,
    required this.preview,
    this.onPizza,
    this.onRestaurant,
  });
  final bool preview;
  final WidgetBuilder? onPizza, onRestaurant;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final openPizza = onPizza == null
        ? null
        : () => showBloomPage(context, onPizza!);
    final openRestaurant = onRestaurant == null
        ? null
        : () => showBloomPage(context, onRestaurant!);
    final width = MediaQuery.sizeOf(context).width;
    final desktop = BloomPage.desktop(width);
    const columns = 3;
    final seq = en ? [2, 1, 0, 5, 4, 3, 8, 7, 6] : [0, 1, 2, 3, 4, 5, 6, 7, 8];
    final chips = en
        ? ['All', 'Most ordered', 'New', 'Filter']
        : ['الكل', 'الأكثر طلبًا', 'جديد', 'تصفية'];
    const gap = SizedBox(height: 18);
    final sources = Row(
      spacing: 12,
      children: [
        Expanded(
          child: _SourceTile(
            icon: 'store',
            title: bbCopy(context, 'المطاعم', 'Restaurants'),
            caption: bbCopy(
              context,
              'من أفضل مطاعم المدينة',
              "From the city's best restaurants",
            ),
            onTap: p.dark ? null : openPizza,
          ),
        ),
        Expanded(
          child: _SourceTile(
            icon: 'pot',
            title: bbCopy(context, 'أعمال بيت', 'Home kitchens'),
            caption: bbCopy(
              context,
              'أطباق منزلية بطعم أصيل',
              'Authentic home-style dishes',
            ),
            onTap: p.dark ? null : openPizza,
          ),
        ),
      ],
    );
    final filters = SizedBox(
      height: 38,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: 4,
        separatorBuilder: (_, _) => const SizedBox(width: 6),
        itemBuilder: (context, i) {
          final foreground = i == 0 ? Colors.white : p.text;
          return Container(
            width: en
                ? [64.0, 136.0, 77.0, 83.0][i]
                : [74.0, 109.0, 76.0, 88.0][i],
            decoration: BoxDecoration(
              color: i == 0 ? p.brand : p.background,
              border: Border.all(color: i == 0 ? p.brand : p.border),
              borderRadius: BorderRadius.circular(99),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              spacing: 4,
              children: [
                BloomGlyph(
                  'categories-${['all', 'popular', 'new', 'filter'][i]}',
                  size: 18,
                  color: foreground,
                ),
                Text(
                  chips[i],
                  style: bbText(14, foreground, weight: 700, line: 20),
                ),
              ],
            ),
          );
        },
      ),
    );
    final dots = Row(
      mainAxisAlignment: MainAxisAlignment.center,
      spacing: 6,
      children: [
        for (final i in [0, 1, 2])
          Container(
            width: i == 0 ? 22 : 14,
            height: 7,
            decoration: BoxDecoration(
              color: i == 0 ? p.brand : p.border,
              borderRadius: BorderRadius.circular(99),
            ),
          ),
      ],
    );
    final banner = _CategoryBanner(
      onTap: p.dark ? null : openRestaurant,
      height: desktop ? 280 : 170,
    );
    final grid = <Widget>[
      for (var offset = 0; offset < seq.length; offset += columns) ...[
        Row(
          textDirection: TextDirection.ltr,
          spacing: 13,
          children: [
            for (var column = 0; column < columns; column++)
              Expanded(
                child: offset + column >= seq.length
                    ? const SizedBox.shrink()
                    : _tile(
                        context,
                        seq[offset + column],
                        en,
                        p,
                        p.dark ? null : openPizza,
                      ),
              ),
          ],
        ),
        const SizedBox(height: 18),
      ],
    ];
    return BloomPage(
      expansive: true,
      child: Column(
        children: [
          BloomPageTitle(
            title: bbCopy(context, 'كل الأصناف', 'All categories'),
            preview: preview,
            backGlyph: 'categories-back',
            flipBack: !en,
            height: 76,
            buttonSize: 52,
            backRadius: 20,
            titleShift: en ? 16 : -12,
            titleWeight: 800,
            background: p.dark ? p.card : p.background,
            backColor: p.elevated,
          ),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 14, 20, 120),
              children: [
                if (desktop)
                  Row(
                    key: const ValueKey('desktop-category-columns'),
                    spacing: 24,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        flex: 5,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [banner, gap, sources, gap, filters],
                        ),
                      ),
                      Expanded(
                        flex: 8,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: grid,
                        ),
                      ),
                    ],
                  )
                else ...[
                  sources,
                  gap,
                  filters,
                  gap,
                  banner,
                  gap,
                  dots,
                  gap,
                  ...grid,
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _tile(
    BuildContext context,
    int index,
    bool en,
    BloomColors p,
    VoidCallback? onTap,
  ) {
    final item = _items[index];
    final extraHeight = BloomPage.desktop(MediaQuery.sizeOf(context).width)
        ? 38.0
        : 0.0;
    return BloomAction(
      radius: 18,
      color: p.wash,
      onTap: onTap,
      child: SizedBox(
        height: 148 + extraHeight,
        child: Stack(
          children: [
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(16),
                  child: ColoredBox(
                    color: item.icon == 'bowl' && !p.dark
                        ? const Color(0xFFEBDEDC)
                        : p.wash,
                    child: Image.asset(
                      item.photo,
                      width: double.infinity,
                      height: 90 + extraHeight,
                      fit: item.icon == 'bowl' ? BoxFit.contain : BoxFit.cover,
                      excludeFromSemantics: true,
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(8, 8, 8, 0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 2,
                    children: [
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        alignment: AlignmentDirectional.centerStart,
                        child: Text(
                          en ? item.en : item.ar,
                          maxLines: 1,
                          style: bbText(14, p.text, weight: 700, line: 20),
                        ),
                      ),
                      Text(
                        en ? '${item.count}+ dishes' : '+${item.count} طبق',
                        maxLines: 1,
                        style: bbText(12, p.muted, line: 16),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            PositionedDirectional(
              end: 8,
              top: item.top + extraHeight,
              child: Container(
                width: 36,
                height: 36,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: p.background,
                  shape: BoxShape.circle,
                  boxShadow: bbShadow,
                ),
                child: BloomGlyph(
                  'categories-${item.icon}',
                  size: 18,
                  color: p.brand,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SourceTile extends StatelessWidget {
  const _SourceTile({
    required this.icon,
    required this.title,
    required this.caption,
    this.onTap,
  });
  final String icon, title, caption;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return SizedBox(
      height: 84,
      child: BloomAction(
        onTap: onTap,
        color: p.background,
        border: p.border,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Row(
            spacing: 8,
            children: [
              Container(
                width: 44,
                height: 44,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: p.wash,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: BloomGlyph('categories-$icon', size: 30, color: p.brand),
              ),
              Expanded(
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 2,
                  children: [
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: AlignmentDirectional.centerStart,
                      child: Text(
                        title,
                        maxLines: 1,
                        style: bbText(17, p.text, weight: 700, line: 24),
                      ),
                    ),
                    Text(
                      caption,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: bbText(12, p.muted, line: 16),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _CategoryBanner extends StatelessWidget {
  const _CategoryBanner({this.onTap, required this.height});
  final VoidCallback? onTap;
  final double height;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    return BloomAction(
      onTap: onTap,
      radius: 22,
      shadow: bbBrandShadow,
      child: SizedBox(
        height: height,
        child: Stack(
          fit: StackFit.expand,
          children: [
            BloomCrop('${homeArt}popular-burger.jpg', height: height),
            DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: en ? Alignment.centerLeft : Alignment.centerRight,
                  end: en ? Alignment.centerRight : Alignment.centerLeft,
                  stops: const [.05, .55, .85],
                  colors: const [
                    Color(0xF58C0D12),
                    Color(0x8C8C0D12),
                    Color(0x008C0D12),
                  ],
                ),
              ),
            ),
            PositionedDirectional(
              start: 18,
              top: height > 170 ? 62 : 17,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 8,
                children: [
                  Container(
                    height: 24,
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    decoration: BoxDecoration(
                      color: const Color(0x33FFFFFF),
                      borderRadius: BorderRadius.circular(99),
                    ),
                    child: Row(
                      spacing: 4,
                      children: [
                        const BloomGlyph('categories-hot', size: 12),
                        Text(
                          bbCopy(context, 'الأكثر طلبًا', 'Most ordered'),
                          style: bbText(12, Colors.white, line: 16),
                        ),
                      ],
                    ),
                  ),
                  Text(
                    bbCopy(context, 'وجبات البرجر', 'Burger meals'),
                    style: bbText(24, Colors.white, weight: 800, line: 32),
                  ),
                  Text(
                    bbCopy(
                      context,
                      'من أفضل المطاعم',
                      'From the best restaurants',
                    ),
                    style: bbText(14, Colors.white, line: 20),
                  ),
                  Container(
                    height: 36,
                    width: en ? 120 : 114,
                    decoration: BoxDecoration(
                      color: p.background,
                      borderRadius: BorderRadius.circular(99),
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      spacing: 6,
                      children: [
                        Text(
                          bbCopy(context, 'اطلب الآن', 'Order now'),
                          style: bbText(14, p.brandText, weight: 700, line: 20),
                        ),
                        BloomGlyph(
                          'categories-order',
                          size: 16,
                          color: p.brandText,
                          flip: en,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

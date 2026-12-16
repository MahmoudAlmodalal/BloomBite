import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../commerce/demo_cart.dart';

const homeArt = 'assets/figma/home/';

class HomeFeaturedPizza extends StatelessWidget {
  const HomeFeaturedPizza({super.key, this.onPizza, this.onCoupons});

  final VoidCallback? onPizza, onCoupons;

  @override
  Widget build(BuildContext context) {
    const white = Colors.white;
    final colors = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final browse = bbCopy(context, 'تصفّح البيتزا', 'Browse pizza');
    final coupons = bbCopy(context, 'كوبونات تجريبية', 'Sample coupons');
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: const Color(0xFF121214),
        borderRadius: BorderRadius.circular(24),
        boxShadow: const [
          BoxShadow(
            color: Color(0x40E62633),
            blurRadius: 24,
            offset: Offset(0, 10),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 8,
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
              child: Row(
                spacing: 6,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 3,
                      children: [
                        Semantics(
                          header: true,
                          child: Text(
                            bbCopy(context, 'بيتزا مميزة', 'Featured pizza'),
                            style: bbText(19, white, weight: 800, line: 24),
                          ),
                        ),
                        Text(
                          bbCopy(
                            context,
                            'من القائمة التجريبية',
                            'From the demo menu',
                          ),
                          style: bbText(11, const Color(0xFFD1D1D8), line: 15),
                        ),
                      ],
                    ),
                  ),
                  if (onCoupons != null)
                    BloomAction(
                      label: coupons,
                      radius: 14,
                      border: const Color(0x66FFFFFF),
                      onTap: onCoupons,
                      child: Container(
                        constraints: const BoxConstraints(minHeight: 44),
                        alignment: Alignment.center,
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                        child: Text(
                          coupons,
                          style: bbText(12, white, weight: 700),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            ClipRRect(
              borderRadius: BorderRadius.circular(18),
              child: SizedBox(
                height: 176,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    const ExcludeSemantics(
                      child: BloomCrop(
                        '${homeArt}offer-pizza.jpg',
                        height: 176,
                        scale: 3.10773,
                        shift: -1.05388,
                      ),
                    ),
                    const DecoratedBox(
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          begin: Alignment.topCenter,
                          end: Alignment.bottomCenter,
                          colors: [Colors.transparent, Color(0x99000000)],
                        ),
                      ),
                    ),
                    if (onPizza != null)
                      PositionedDirectional(
                        end: 12,
                        bottom: 12,
                        child: BloomAction(
                          label: browse,
                          onTap: onPizza,
                          radius: 24,
                          color: white,
                          child: Container(
                            constraints: const BoxConstraints(minHeight: 44),
                            padding: const EdgeInsets.symmetric(horizontal: 14),
                            child: Row(
                              spacing: 7,
                              children: [
                                Text(
                                  browse,
                                  style: bbText(
                                    13,
                                    const Color(0xFF9B0710),
                                    weight: 800,
                                  ),
                                ),
                                BloomGlyph(
                                  'cta',
                                  size: 16,
                                  flip: en,
                                  color: colors.brandText,
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

const homeCategories = [
  (id: 'pizza', ar: 'بيتزا', en: 'Pizza', round: false),
  (id: 'burger', ar: 'برجر', en: 'Burger', round: false),
  (id: 'fish', ar: 'سمك', en: 'Fish', round: true),
  (id: 'chicken', ar: 'دجاج', en: 'Chicken', round: true),
  (id: 'shawarma', ar: 'شاورما', en: 'Shawarma', round: true),
];

class HomeCategories extends StatelessWidget {
  const HomeCategories({super.key, this.actions = const {}, this.onSeeAll});

  final Map<String, VoidCallback?> actions;
  final VoidCallback? onSeeAll;

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final categories = en ? homeCategories.reversed : homeCategories;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        BloomSectionHeading(
          title: bbCopy(context, 'الأصناف', 'Categories'),
          subtitle: bbCopy(
            context,
            'استكشف مطاعمك المفضلة حسب الصنف',
            'Explore your favorite restaurants by\ncategory',
          ),
          glyph: 'grid',
          link: bbCopy(context, 'عرض كل الأصناف', 'See all categories'),
          onTap: onSeeAll,
        ),
        const SizedBox(height: 14),
        Row(
          textDirection: TextDirection.ltr,
          spacing: 8,
          children: [
            for (final item in categories)
              Expanded(
                child: BloomAction(
                  onTap: actions[item.id],
                  radius: 18,
                  color: colors.dark
                      ? colors.elevated
                      : colors.wash.withValues(alpha: .5),
                  border: colors.dark
                      ? colors.border
                      : colors.border.withValues(alpha: .4),
                  child: SizedBox(
                    height: 112,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      child: Column(
                        children: [
                          SizedBox(
                            height: 58,
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(
                                item.round ? 999 : 0,
                              ),
                              child: Image.asset(
                                '${homeArt}category-${item.id}.png',
                                width: 58,
                                height: 58,
                                fit: BoxFit.contain,
                                excludeFromSemantics: true,
                              ),
                            ),
                          ),
                          const SizedBox(height: 8),
                          Flexible(
                            child: FittedBox(
                              fit: BoxFit.scaleDown,
                              child: Text(
                                en ? item.en : item.ar,
                                maxLines: 1,
                                style: bbText(
                                  14,
                                  colors.text,
                                  weight: 700,
                                  line: 20,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

const homeDishes = [
  (
    dish: DemoDish.burger,
    rank: 1,
    rating: '4.8 (12,340)',
    scale: 1.961543,
    shift: -.480769,
  ),
  (
    dish: DemoDish.pasta,
    rank: 2,
    rating: '4.7 (8,921)',
    scale: 1.307695,
    shift: -.153846,
  ),
];

class HomeDishes extends StatelessWidget {
  const HomeDishes({super.key, this.onSeeAll, this.onAdd});

  final VoidCallback? onSeeAll;
  final ValueChanged<DemoDish>? onAdd;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final desktop = MediaQuery.sizeOf(context).width >= 1024;
    final imageHeight = desktop ? 205.0 : 130.0;
    final dishes = en ? homeDishes.reversed : homeDishes;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        BloomSectionHeading(
          title: bbCopy(context, 'الأكثر طلبًا', 'Most ordered'),
          subtitle: bbCopy(
            context,
            'الوجبات التي يفضلها عملاؤنا',
            'Meals our customers love',
          ),
          glyph: 'flame',
          link: bbCopy(context, 'عرض الكل', 'See all'),
          onTap: onSeeAll,
        ),
        const SizedBox(height: 14),
        Row(
          textDirection: TextDirection.ltr,
          spacing: 12,
          children: [
            for (final item in dishes)
              Expanded(
                child: Container(
                  decoration: BoxDecoration(
                    color: p.background,
                    border: Border.all(color: p.border),
                    borderRadius: BorderRadius.circular(20),
                    boxShadow: bbShadow,
                  ),
                  clipBehavior: Clip.antiAlias,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      SizedBox(
                        height: imageHeight,
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            BloomCrop(
                              item.dish.photo,
                              height: imageHeight,
                              scale: desktop ? 1 : item.scale,
                              shift: desktop ? 0 : item.shift,
                            ),
                            PositionedDirectional(
                              end: 10,
                              top: 10,
                              child: Container(
                                width: 32,
                                height: 32,
                                decoration: BoxDecoration(
                                  color: p.dark
                                      ? p.background
                                      : const Color(0xD9FFFFFF),
                                  shape: BoxShape.circle,
                                ),
                                child: Center(
                                  child: BloomGlyph(
                                    'heart',
                                    size: 16,
                                    color: p.text,
                                  ),
                                ),
                              ),
                            ),
                            PositionedDirectional(
                              start: 15,
                              top: 12,
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: p.brand,
                                  borderRadius: BorderRadius.circular(999),
                                ),
                                child: Row(
                                  spacing: 4,
                                  children: [
                                    const BloomGlyph('crown', size: 12),
                                    Text(
                                      '#${item.rank}',
                                      style: bbText(
                                        12,
                                        Colors.white,
                                        weight: 700,
                                        line: 15,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          spacing: 6,
                          children: [
                            Text(
                              item.dish.label(english: en),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: bbText(17, p.text, weight: 700, line: 24),
                            ),
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              spacing: 4,
                              children: [
                                const BloomGlyph('star', size: 13),
                                Text(
                                  item.rating,
                                  textDirection: TextDirection.ltr,
                                  style: bbText(12, p.secondary, line: 16),
                                ),
                              ],
                            ),
                            Row(
                              spacing: 4,
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                if (en)
                                  Text(
                                    '₪${item.dish.price}',
                                    style: bbText(
                                      19,
                                      p.brandText,
                                      weight: 700,
                                      line: 24,
                                    ),
                                  ),
                                Flexible(
                                  child: BloomAction(
                                    onTap: onAdd == null
                                        ? null
                                        : () => onAdd!(item.dish),
                                    label: en
                                        ? 'Add ${item.dish.en} to cart'
                                        : 'أضف ${item.dish.ar} إلى السلة',
                                    radius: 99,
                                    color: p.brand,
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 7,
                                      ),
                                      child: SizedBox(
                                        height: 44,
                                        child: FittedBox(
                                          fit: BoxFit.scaleDown,
                                          child: Row(
                                            spacing: 3,
                                            children: [
                                              const BloomGlyph(
                                                'addCart',
                                                size: 14,
                                              ),
                                              Text(
                                                bbCopy(
                                                  context,
                                                  'أضف إلى السلة',
                                                  'Add to cart',
                                                ),
                                                style: bbText(
                                                  12,
                                                  Colors.white,
                                                  line: 16,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                                if (!en)
                                  Text(
                                    '₪${item.dish.price}',
                                    textDirection: TextDirection.ltr,
                                    style: bbText(
                                      19,
                                      p.brandText,
                                      weight: 700,
                                      line: 24,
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
      ],
    );
  }
}

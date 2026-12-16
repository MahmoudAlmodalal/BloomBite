import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';

const homeArt = 'assets/figma/home/';

class HomeDeals extends StatelessWidget {
  const HomeDeals({super.key, this.onOrder, this.onTitle});

  final VoidCallback? onOrder;
  final VoidCallback? onTitle;

  @override
  Widget build(BuildContext context) {
    const white = Colors.white;
    final colors = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    return LayoutBuilder(
      builder: (context, constraints) {
        final narrow = constraints.maxWidth < 341;
        final split = constraints.maxWidth - 172;
        return Container(
          height: narrow ? 298 : 269,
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
          child: Stack(
            children: [
              Positioned(
                left: en ? 186 : -90,
                top: -110,
                child: const _DealGlow(260, 200),
              ),
              Positioned(
                left: en ? -74 : 250,
                top: -60,
                child: const _DealGlow(180, 180),
              ),
              PositionedDirectional(
                start: 12,
                end: narrow ? 12 : 173,
                top: 10,
                child: BloomAction(
                  onTap: onTitle,
                  label: onTitle == null
                      ? null
                      : bbCopy(context, 'عروض اليوم', "Today's Deals"),
                  radius: 12,
                  child: Row(
                    children: [
                      const BloomGlyph('tag', size: 22),
                      const SizedBox(width: 10),
                      Flexible(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Semantics(
                              header: true,
                              child: SizedBox(
                                height: narrow ? 28 : 40,
                                child: Align(
                                  alignment: AlignmentDirectional.centerStart,
                                  child: FittedBox(
                                    fit: BoxFit.scaleDown,
                                    child: Text(
                                      bbCopy(
                                        context,
                                        'عروض اليوم',
                                        "Today's Deals",
                                      ),
                                      maxLines: 1,
                                      style: bbText(
                                        21,
                                        white,
                                        weight: 800,
                                        line: narrow ? 28 : 40,
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              bbCopy(
                                context,
                                'عروض خاصة لفترة محدودة',
                                'Limited-time special offers',
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: bbText(11, white, line: 16),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              if (!narrow)
                PositionedDirectional(
                  start: split,
                  top: 26,
                  child: const SizedBox(
                    width: 1,
                    height: 26,
                    child: ColoredBox(color: Color(0x59FFFFFF)),
                  ),
                ),
              PositionedDirectional(
                end: 12,
                top: narrow ? 60 : 12,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(
                      bbCopy(context, 'ينتهي خلال', 'Ends in'),
                      style: bbText(11, const Color(0xCCFFFFFF), line: 12),
                    ),
                    const SizedBox(height: 4),
                    Directionality(
                      textDirection: TextDirection.ltr,
                      child: Container(
                        width: 146.4,
                        height: 38.4,
                        decoration: BoxDecoration(
                          color: const Color(0x1AFFFFFF),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(
                            color: const Color(0xE6FFCCCC),
                            width: 1.2,
                          ),
                        ),
                        padding: EdgeInsets.only(
                          left: en ? 10 : 6,
                          right: en ? 5 : 10,
                        ),
                        child: Center(
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              for (final n in ['02', ':', '14', ':', '36'])
                                if (n == ':')
                                  Text(n, style: bbText(13, white, weight: 700))
                                else
                                  Container(
                                    width: 28,
                                    height: 26,
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      color: const Color(0xFF8C080F),
                                      borderRadius: BorderRadius.circular(7),
                                    ),
                                    child: Text(
                                      n,
                                      style: bbText(
                                        14,
                                        white,
                                        weight: 700,
                                        line: 17,
                                      ),
                                    ),
                                  ),
                              const BloomGlyph('clock', size: 16),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              Positioned(
                left: 10,
                right: 10,
                top: narrow ? 119 : 90,
                height: 161,
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(18),
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      const BloomCrop(
                        '${homeArt}offer-pizza.jpg',
                        height: 161,
                        scale: 3.10773,
                        shift: -1.05388,
                      ),
                      const DecoratedBox(
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            stops: [0, .6, 1],
                            colors: [
                              Color(0xA6000000),
                              Color(0x1A000000),
                              Colors.transparent,
                            ],
                          ),
                        ),
                      ),
                      PositionedDirectional(
                        end: 12,
                        top: 14,
                        child: Container(
                          width: en ? 107 : 111,
                          height: 34,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: const Color(0xFFDB141F),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            bbCopy(context, 'خصم 30%', '30% OFF'),
                            style: bbText(20, white, weight: 800, line: 22),
                          ),
                        ),
                      ),
                      PositionedDirectional(
                        end: 16,
                        top: 56,
                        child: Text(
                          bbCopy(
                            context,
                            'على جميع أنواع البيتزا',
                            'On all pizzas',
                          ),
                          style: bbText(11, white, line: 12),
                        ),
                      ),
                      PositionedDirectional(
                        end: 14,
                        top: 111,
                        child: SizedBox(
                          width: en ? 115 : 110,
                          height: 36,
                          child: BloomAction(
                            onTap: onOrder,
                            radius: 24,
                            color: white,
                            shadow: bbShadow,
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Text(
                                  bbCopy(context, 'اطلب الآن', 'Order now'),
                                  style: bbText(
                                    13,
                                    colors.brandText,
                                    weight: 700,
                                  ),
                                ),
                                const SizedBox(width: 8),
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
                      IgnorePointer(
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(18),
                            border: Border.all(color: const Color(0x59FFFFFF)),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              Positioned(
                bottom: 6,
                left: 0,
                right: 0,
                child: Center(
                  child: Container(
                    width: 30,
                    height: 5,
                    decoration: BoxDecoration(
                      color: white,
                      borderRadius: BorderRadius.circular(4),
                    ),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _DealGlow extends StatelessWidget {
  const _DealGlow(this.width, this.height);
  final double width;
  final double height;

  @override
  Widget build(BuildContext context) => Container(
    width: width,
    height: height,
    decoration: const BoxDecoration(
      color: Color(0x0DFFFFFF),
      shape: BoxShape.circle,
    ),
  );
}

const homeCategories = [
  (id: 'pizza', ar: 'بيتزا', en: 'Pizza', round: false),
  (id: 'burger', ar: 'برجر', en: 'Burger', round: false),
  (id: 'fish', ar: 'سمك', en: 'Fish', round: true),
  (id: 'chicken', ar: 'دجاج', en: 'Chicken', round: true),
  (id: 'shawarma', ar: 'شاورما', en: 'Shawarma', round: true),
];

class HomeCategories extends StatelessWidget {
  const HomeCategories({super.key, this.onCategory, this.onSeeAll});

  final ValueChanged<String>? onCategory;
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
                  onTap: onCategory == null ? null : () => onCategory!(item.id),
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
    id: 'burger',
    ar: 'برجر كلاسيك',
    en: 'Classic Burger',
    rank: 1,
    price: 28,
    rating: '4.8 (12,340)',
    scale: 1.961543,
    shift: -.480769,
  ),
  (
    id: 'pasta',
    ar: 'باستا بولونيز',
    en: 'Pasta Bolognese',
    rank: 2,
    price: 32,
    rating: '4.7 (8,921)',
    scale: 1.307695,
    shift: -.153846,
  ),
];

class HomeDishes extends StatelessWidget {
  const HomeDishes({super.key, this.onOpen, this.onSeeAll, this.onAdd});

  final VoidCallback? onOpen;
  final VoidCallback? onSeeAll;
  final ValueChanged<String>? onAdd;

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
                      BloomAction(
                        onTap: onOpen,
                        radius: 0,
                        label: en ? item.en : item.ar,
                        child: SizedBox(
                          height: imageHeight,
                          child: Stack(
                            fit: StackFit.expand,
                            children: [
                              BloomCrop(
                                '${homeArt}popular-${item.id}.jpg',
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
                      ),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          spacing: 6,
                          children: [
                            Text(
                              en ? item.en : item.ar,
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
                                    '₪${item.price}',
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
                                        : () => onAdd!(item.id),
                                    radius: 99,
                                    color: p.brand,
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 7,
                                      ),
                                      child: SizedBox(
                                        height: 30,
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
                                    '₪${item.price}',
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

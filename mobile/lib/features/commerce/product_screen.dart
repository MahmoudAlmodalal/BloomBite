import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import 'commerce_art.dart';

const _sizes = [
  ('small', 'صغير', 'Small', '24 سم', '24 cm', 26.0),
  ('medium', 'وسط', 'Medium', '30 سم', '30 cm', 32.0),
  ('large', 'كبير', 'Large', '36 سم', '36 cm', 38.0),
];
const _crusts = [
  ('crispy', 'مقرمشة', 'Crispy', '', '', 28.0),
  ('classic', 'تقليدية', 'Classic', '', '', 28.0),
  ('thin', 'رقيقة', 'Thin', '', '', 28.0),
];
const _extras = [
  ('cheese', 'جبنة إضافية', 'Extra cheese', 4),
  ('pepperoni', 'بيبروني', 'Pepperoni', 5),
  ('mushroom', 'فطر', 'Mushroom', 3),
  ('olive', 'زيتون', 'Olives', 2),
];

typedef PizzaConfiguration = ({
  String key,
  String descriptionAr,
  String descriptionEn,
  int unitPrice,
  int quantity,
});

/// V4 Product 260:259 / 357:3775 / 338:3541 / 342:4395.
class ProductScreen extends StatefulWidget {
  const ProductScreen({
    super.key,
    required this.preview,
    required this.onRestaurant,
    this.onAdd,
  });
  final bool preview;
  final WidgetBuilder onRestaurant;
  final ValueChanged<PizzaConfiguration>? onAdd;
  @override
  State<ProductScreen> createState() => _ProductScreenState();
}

class _ProductScreenState extends State<ProductScreen> {
  int _size = 1, _crust = 1, _count = 1;
  final Set<int> _addOns = {};

  int get _unit =>
      22 + _addOns.fold(0, (sum, index) => sum + _extras[index].$4);

  void _add() {
    final extras = _addOns.toList()..sort();
    final size = _sizes[_size];
    final crust = _crusts[_crust];
    String description(bool en) => [
      en ? size.$3 : size.$2,
      en ? '${crust.$3} crust' : 'عجينة ${crust.$2}',
      for (final i in extras) en ? _extras[i].$3 : _extras[i].$2,
    ].join(' • ');
    final fingerprint = extras.map((i) => _extras[i].$1).join(',');
    widget.onAdd?.call((
      key: 'pizza:${size.$1}:${crust.$1}:$fingerprint',
      descriptionAr: description(false),
      descriptionEn: description(true),
      unitPrice: _unit,
      quantity: _count,
    ));
  }

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final textOnBrand = p.dark ? p.background : Colors.white;
    final shift = widget.preview ? 0.0 : -36.0;
    return BloomPage(
      child: Stack(
        children: [
          ListView(
            padding: EdgeInsets.zero,
            children: [
              SizedBox(
                height: 290 + shift,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    BloomCrop(
                      'assets/figma/search/napoli.jpg',
                      height: 290 + shift,
                    ),
                    const Positioned(
                      left: 0,
                      right: 0,
                      top: 0,
                      height: 120,
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                            colors: [Color(0x73000000), Colors.transparent],
                          ),
                        ),
                      ),
                    ),
                    if (widget.preview)
                      const Positioned(
                        left: 0,
                        right: 0,
                        top: 0,
                        child: BloomPreviewStatus(ink: Colors.white),
                      ),
                    PositionedDirectional(
                      start: 20,
                      top: 56 + shift,
                      child: CommerceHeroButton(
                        group: 'product',
                        glyph: 'back',
                        size: 46,
                        radius: 16,
                        flip: en && !p.dark,
                        label: bbCopy(context, 'رجوع', 'Back'),
                        onTap: () => Navigator.of(context).maybePop(),
                      ),
                    ),
                    PositionedDirectional(
                      end: 20,
                      top: 56 + shift,
                      child: CommerceHeroButton(
                        group: 'product',
                        glyph: 'heart',
                        size: 46,
                        radius: 16,
                        label: bbCopy(context, 'المفضلة', 'Favorite'),
                      ),
                    ),
                    PositionedDirectional(
                      end: 20,
                      top: 110 + shift,
                      child: CommerceHeroButton(
                        group: 'product',
                        glyph: 'share',
                        size: 46,
                        radius: 16,
                        label: bbCopy(context, 'مشاركة', 'Share'),
                      ),
                    ),
                    PositionedDirectional(
                      end: 20,
                      top: 250 + shift,
                      child: Row(
                        textDirection: en
                            ? TextDirection.rtl
                            : TextDirection.ltr,
                        spacing: 5,
                        children: [
                          for (final i in [0, 1, 2])
                            Container(
                              width: i == 0 ? 20 : 14,
                              height: 6,
                              decoration: BoxDecoration(
                                color: i == 0
                                    ? p.brand
                                    : const Color(0xB3FFFFFF),
                                borderRadius: BorderRadius.circular(99),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              Transform.translate(
                offset: const Offset(0, -20),
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: p.background,
                    borderRadius: const BorderRadius.vertical(
                      top: Radius.circular(26),
                    ),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(20, 22, 20, 130),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      spacing: 18,
                      children: [
                        Row(
                          spacing: 4,
                          children: [
                            Expanded(
                              child: Semantics(
                                header: true,
                                child: FittedBox(
                                  fit: BoxFit.scaleDown,
                                  alignment: AlignmentDirectional.centerStart,
                                  child: Text(
                                    bbCopy(
                                      context,
                                      'بيتزا مارغريتا',
                                      'Margherita Pizza',
                                    ),
                                    style: bbText(
                                      28,
                                      p.text,
                                      weight: 800,
                                      line: 40,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 6,
                              ),
                              decoration: BoxDecoration(
                                color: p.wash,
                                borderRadius: BorderRadius.circular(99),
                              ),
                              child: Row(
                                spacing: 4,
                                children: [
                                  const CommerceGlyph(
                                    'product',
                                    'popular',
                                    size: 14,
                                  ),
                                  Text(
                                    bbCopy(
                                      context,
                                      'الأكثر طلبًا',
                                      'Most ordered',
                                    ),
                                    style: bbText(
                                      12,
                                      p.brandText,
                                      weight: 700,
                                      line: 16,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        Text(
                          bbCopy(
                            context,
                            'صلصة طماطم طبيعية، جبنة موزاريلا طازجة، وأوراق الريحان.',
                            'Natural tomato sauce, fresh mozzarella and basil leaves.',
                          ),
                          style: bbText(14, p.secondary, line: 20),
                        ),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          spacing: 4,
                          children: [
                            Flexible(
                              child: FittedBox(
                                fit: BoxFit.scaleDown,
                                child: Row(
                                  spacing: 4,
                                  children: [
                                    const CommerceGlyph(
                                      'product',
                                      'time',
                                      size: 16,
                                    ),
                                    Text(
                                      bbCopy(
                                        context,
                                        '25 - 35 دقيقة',
                                        '25 - 35 min',
                                      ),
                                      style: bbText(
                                        12,
                                        p.secondary,
                                        weight: 700,
                                        line: 16,
                                      ),
                                    ),
                                    Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 3,
                                      ),
                                      child: Text(
                                        '|',
                                        style: bbText(14, p.border),
                                      ),
                                    ),
                                    const CommerceGlyph(
                                      'product',
                                      'star',
                                      size: 16,
                                    ),
                                    Text(
                                      '4.8',
                                      style: bbText(14, p.text, weight: 700),
                                    ),
                                    Text('(1,590)', style: bbText(12, p.muted)),
                                  ],
                                ),
                              ),
                            ),
                            Text(
                              en ? '22.00 ₪' : '₪ 22.00',
                              textDirection: TextDirection.ltr,
                              style: bbText(
                                24,
                                p.brandText,
                                weight: 700,
                                line: 29,
                              ),
                            ),
                          ],
                        ),
                        SizedBox(
                          height: 80,
                          child: BloomAction(
                            color: p.background,
                            onTap: () =>
                                showBloomPage(context, widget.onRestaurant),
                            child: Padding(
                              padding: const EdgeInsets.all(12),
                              child: Row(
                                spacing: 12,
                                children: [
                                  Container(
                                    width: 56,
                                    height: 56,
                                    decoration: BoxDecoration(
                                      color: const Color(0xFF8C141A),
                                      borderRadius: BorderRadius.circular(16),
                                    ),
                                    child: Column(
                                      mainAxisAlignment:
                                          MainAxisAlignment.center,
                                      children: [
                                        const CommerceGlyph(
                                          'product',
                                          'chef',
                                          size: 18,
                                        ),
                                        Text(
                                          'Italiano',
                                          style: bbText(
                                            10,
                                            Colors.white,
                                            weight: 700,
                                            line: 12,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  Expanded(
                                    child: Column(
                                      mainAxisAlignment:
                                          MainAxisAlignment.center,
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      spacing: 2,
                                      children: [
                                        Row(
                                          spacing: 6,
                                          children: [
                                            Flexible(
                                              child: Text(
                                                bbCopy(
                                                  context,
                                                  'مطعم إيطاليانو',
                                                  'Italiano Restaurant',
                                                ),
                                                style: bbText(
                                                  17,
                                                  p.text,
                                                  weight: 700,
                                                  line: 24,
                                                ),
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
                                              child: const CommerceGlyph(
                                                'product',
                                                'verified',
                                                size: 11,
                                              ),
                                            ),
                                          ],
                                        ),
                                        Text(
                                          bbCopy(
                                            context,
                                            'أطباق إيطالية أصلية',
                                            'Authentic Italian dishes',
                                          ),
                                          style: bbText(
                                            12,
                                            p.secondary,
                                            line: 16,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  CommerceGlyph(
                                    'product',
                                    'restaurantArrow',
                                    size: 18,
                                    flip: en && !p.dark,
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                        _choices(
                          context,
                          bbCopy(context, 'الحجم', 'Size'),
                          _sizes,
                          _size,
                          true,
                          (i) => setState(() => _size = i),
                        ),
                        _choices(
                          context,
                          bbCopy(context, 'نوع العجينة', 'Crust type'),
                          _crusts,
                          _crust,
                          false,
                          (i) => setState(() => _crust = i),
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          spacing: 18,
                          children: [
                            Row(
                              spacing: 5,
                              children: [
                                Text(
                                  bbCopy(context, 'إضافات', 'Add-ons'),
                                  style: bbText(
                                    17,
                                    p.text,
                                    weight: 700,
                                    line: 24,
                                  ),
                                ),
                                Text(
                                  bbCopy(context, '(اختياري)', '(optional)'),
                                  style: bbText(12, p.muted, line: 16),
                                ),
                              ],
                            ),
                            Row(
                              spacing: 8,
                              children: [
                                for (final (i, e) in _extras.indexed)
                                  Expanded(
                                    child: Container(
                                      height: 142,
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 3,
                                        vertical: 12,
                                      ),
                                      decoration: BoxDecoration(
                                        color: p.elevated,
                                        borderRadius: BorderRadius.circular(20),
                                      ),
                                      child: Column(
                                        spacing: 4,
                                        children: [
                                          ClipRRect(
                                            borderRadius: BorderRadius.circular(
                                              10,
                                            ),
                                            child: Image.asset(
                                              'assets/figma/product/${e.$1}.jpg',
                                              width: 64,
                                              height: 40,
                                              fit: BoxFit.cover,
                                              excludeFromSemantics: true,
                                            ),
                                          ),
                                          FittedBox(
                                            fit: BoxFit.scaleDown,
                                            child: Text(
                                              en ? e.$3 : e.$2,
                                              style: bbText(
                                                14,
                                                p.text,
                                                weight: 700,
                                                line: 20,
                                              ),
                                            ),
                                          ),
                                          Text(
                                            en
                                                ? '+ ₪${e.$4}.00'
                                                : '+ ${e.$4}.00 ₪',
                                            textDirection: TextDirection.ltr,
                                            style: bbText(
                                              12,
                                              p.secondary,
                                              line: 16,
                                            ),
                                          ),
                                          SizedBox.square(
                                            dimension: 30,
                                            child: BloomAction(
                                              label: en ? e.$3 : e.$2,
                                              selected: _addOns.contains(i),
                                              radius: 12,
                                              onTap: () => setState(() {
                                                if (!_addOns.remove(i)) {
                                                  _addOns.add(i);
                                                }
                                              }),
                                              color: _addOns.contains(i)
                                                  ? p.brand
                                                  : p.background,
                                              shadow: bbShadow,
                                              child: Center(
                                                child: CommerceGlyph(
                                                  'product',
                                                  _addOns.contains(i)
                                                      ? 'check'
                                                      : 'extra',
                                                  size: 16,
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
                            spacing: 6,
                            children: [
                              const CommerceGlyph('product', 'info', size: 22),
                              Expanded(
                                child: Text(
                                  bbCopy(
                                    context,
                                    'معلومات إضافية',
                                    'More info',
                                  ),
                                  style: bbText(
                                    14,
                                    p.text,
                                    weight: 700,
                                    line: 20,
                                  ),
                                ),
                              ),
                              Container(width: 1, height: 30, color: p.border),
                              const CommerceGlyph(
                                'product',
                                'calories',
                                size: 22,
                              ),
                              Expanded(
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      bbCopy(
                                        context,
                                        'السعرات الحرارية',
                                        'Calories',
                                      ),
                                      style: bbText(
                                        12,
                                        p.text,
                                        weight: 700,
                                        line: 16,
                                      ),
                                      maxLines: 1,
                                    ),
                                    Text(
                                      bbCopy(context, '285 كالوري', '285 kcal'),
                                      style: bbText(12, p.muted, line: 16),
                                    ),
                                  ],
                                ),
                              ),
                              CommerceGlyph(
                                'product',
                                'more',
                                size: 18,
                                flip: en && !p.dark,
                              ),
                            ],
                          ),
                        ),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              bbCopy(
                                context,
                                'آراء العملاء (342)',
                                'Customer reviews (342)',
                              ),
                              style: bbText(17, p.text, weight: 700, line: 24),
                            ),
                            Row(
                              spacing: 4,
                              children: [
                                Text(
                                  bbCopy(context, 'عرض الكل', 'See all'),
                                  style: bbText(
                                    14,
                                    p.brandText,
                                    weight: 700,
                                    line: 20,
                                  ),
                                ),
                                CommerceGlyph(
                                  'product',
                                  'reviews',
                                  size: 16,
                                  flip: en && !p.dark,
                                ),
                              ],
                            ),
                          ],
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
            bottom: 0,
            child: Container(
              height: widget.preview ? 101 : 78,
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
              decoration: BoxDecoration(
                color: p.background,
                borderRadius: const BorderRadius.vertical(
                  top: Radius.circular(24),
                ),
                boxShadow: bbShadow,
              ),
              child: Stack(
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 12,
                    children: [
                      Expanded(
                        flex: 213,
                        child: SizedBox(
                          height: 59,
                          child: BloomAction(
                            color: p.brand,
                            shadow: bbBrandShadow,
                            onTap: widget.onAdd == null ? null : _add,
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              spacing: 12,
                              children: [
                                const CommerceGlyph(
                                  'product',
                                  'cart',
                                  size: 24,
                                ),
                                Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    Text(
                                      bbCopy(
                                        context,
                                        'أضف إلى السلة',
                                        'Add to cart',
                                      ),
                                      style: bbText(
                                        16,
                                        textOnBrand,
                                        weight: 700,
                                        line: 22,
                                      ),
                                    ),
                                    Text(
                                      en
                                          ? '${_unit * _count}.00 ₪'
                                          : '₪ ${_unit * _count}.00',
                                      textDirection: TextDirection.ltr,
                                      style: bbText(
                                        14,
                                        textOnBrand,
                                        weight: 700,
                                        line: 17,
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                      Expanded(
                        flex: 125,
                        child: Container(
                          height: 56,
                          padding: const EdgeInsets.symmetric(horizontal: 5),
                          decoration: BoxDecoration(
                            color: p.wash,
                            borderRadius: BorderRadius.circular(20),
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              _quantity(context, true),
                              Flexible(
                                child: FittedBox(
                                  fit: BoxFit.scaleDown,
                                  child: Text(
                                    '$_count',
                                    style: bbText(
                                      18,
                                      p.text,
                                      weight: 700,
                                      line: 22,
                                    ),
                                  ),
                                ),
                              ),
                              _quantity(context, false),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (widget.preview)
                    const Positioned.fill(child: BloomHomeIndicator()),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _quantity(BuildContext context, bool inc) => SizedBox.square(
    dimension: 32,
    child: BloomAction(
      label: inc
          ? bbCopy(context, 'زيادة الكمية', 'Increase quantity')
          : bbCopy(context, 'تقليل الكمية', 'Decrease quantity'),
      onTap: !inc && _count == 1
          ? null
          : () => setState(() => _count += inc ? 1 : -1),
      radius: 12,
      child: Center(
        child: CommerceGlyph('product', inc ? 'plus' : 'minus', size: 20),
      ),
    ),
  );

  Widget _choices(
    BuildContext context,
    String title,
    List<(String, String, String, String, String, double)> choices,
    int selected,
    bool size,
    ValueChanged<int> select,
  ) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 18,
      children: [
        Row(
          spacing: 4,
          children: [
            Text(title, style: bbText(17, p.text, weight: 700, line: 24)),
            Text('*', style: bbText(17, p.brandText, weight: 700, line: 24)),
          ],
        ),
        Row(
          spacing: 10,
          children: [
            for (final (index, item) in choices.indexed)
              Expanded(
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    SizedBox(
                      height: size ? 66 : 51,
                      child: BloomAction(
                        label: en ? item.$3 : item.$2,
                        selected: selected == index,
                        onTap: () => select(index),
                        color: selected == index ? p.wash : p.background,
                        border: selected == index ? p.brandText : p.border,
                        shadow: bbShadow,
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 5),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            spacing: 6,
                            children: [
                              CommerceGlyph('product', item.$1, size: item.$6),
                              Flexible(
                                child: FittedBox(
                                  fit: BoxFit.scaleDown,
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      Text(
                                        en ? item.$3 : item.$2,
                                        style: bbText(
                                          17,
                                          p.text,
                                          weight: 700,
                                          line: 24,
                                        ),
                                      ),
                                      if (size)
                                        Text(
                                          en ? item.$5 : item.$4,
                                          style: bbText(12, p.muted, line: 15),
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
                    if (selected == index)
                      PositionedDirectional(
                        end: 0,
                        top: -10,
                        child: IgnorePointer(
                          child: Container(
                            width: 22,
                            height: 22,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: p.brand,
                              shape: BoxShape.circle,
                            ),
                            child: const CommerceGlyph(
                              'product',
                              'check',
                              size: 12,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
          ],
        ),
      ],
    );
  }
}

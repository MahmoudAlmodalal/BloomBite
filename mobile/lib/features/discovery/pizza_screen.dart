import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../home/home_feed.dart';
import '../home/home_header.dart';
import 'pizza_filters.dart';

const _cards = [
  (
    ar: 'بيتزا بيبروني',
    en: 'Pepperoni Pizza',
    arMaker: 'بيتزا هب',
    enMaker: 'Pizza Hub',
    time: '20 - 30',
    rating: '4.8',
    price: '25.00',
    photo: '${homeArt}offer-pizza.jpg',
    arDesc: 'صلصة طماطم، جبن موتزاريلا، وشرائح البيبروني.',
    enDesc: 'Tomato sauce, mozzarella and pepperoni slices.',
  ),
  (
    ar: 'بيتزا مارغريتا',
    en: 'Margherita Pizza',
    arMaker: 'مطعم إيطاليانو',
    enMaker: 'Italiano Restaurant',
    time: '25 - 35',
    rating: '4.7',
    price: '22.00',
    photo: 'assets/figma/search/napoli.jpg',
    arDesc: 'صلصة طماطم طازجة، جبن موتزاريلا، وريحان.',
    enDesc: 'Fresh tomato sauce, mozzarella and basil.',
  ),
  (
    ar: 'بيتزا خضار منزلية',
    en: 'Homemade Veggie Pizza',
    arMaker: 'أكلات بيت',
    enMaker: 'Home Kitchen',
    time: '30 - 45',
    rating: '4.9',
    price: '20.00',
    photo: 'assets/figma/results/vegetable-pizza.jpg',
    arDesc: 'خضار مشكلة، جبن، وصلصة خاصة.',
    enDesc: 'Mixed veggies, cheese and special sauce.',
  ),
];

/// V4 Pizza results 257:879 / 368:1332 / 365:1104 / 369:816.
class PizzaScreen extends StatefulWidget {
  const PizzaScreen({
    super.key,
    required this.preview,
    this.onProduct,
    this.onCart,
    this.cartCount = 2,
  });
  final bool preview;
  final WidgetBuilder? onProduct, onCart;
  final int cartCount;
  @override
  State<PizzaScreen> createState() => _PizzaScreenState();
}

class _PizzaScreenState extends State<PizzaScreen> {
  final _scroll = ScrollController();
  var _applied = PizzaFilterDraft();
  final _query = TextEditingController();
  bool _showing = false;

  @override
  void dispose() {
    _scroll.dispose();
    _query.dispose();
    super.dispose();
  }

  List<int> _matches(PizzaFilterDraft draft) {
    String normalize(String value) =>
        value.toLowerCase().replaceAll(RegExp(r'[\u064B-\u065F]'), '').trim();
    final query = normalize(_query.text);
    final terms = query.split(RegExp(r'\s+'));
    double price(int i) => double.parse(_cards[i].price);
    double rating(int i) => double.parse(_cards[i].rating);
    int eta(int i) => int.parse(_cards[i].time.split(' ').first);
    final matches = [
      for (var i = 0; i < _cards.length; i++)
        if ((!draft.homeKitchen || i == 2) &&
            terms.every(
              normalize(
                '${_cards[i].ar} ${_cards[i].en} ${_cards[i].arMaker} ${_cards[i].enMaker}',
              ).contains,
            ) &&
            (switch (draft.price) {
              0 => price(i) < 25,
              1 => price(i) >= 25 && price(i) <= 40,
              2 => price(i) > 40,
              _ => true,
            }) &&
            (switch (draft.rating) {
              0 => rating(i) >= 4.5,
              1 => rating(i) >= 4.0,
              _ => true,
            }))
          i,
    ];
    matches.sort((a, b) {
      final order = switch (draft.sort) {
        1 => rating(b).compareTo(rating(a)),
        2 => eta(a).compareTo(eta(b)),
        3 => price(a).compareTo(price(b)),
        _ => 0,
      };
      return order == 0 ? a.compareTo(b) : order;
    });
    return matches;
  }

  Future<void> _filter() async {
    FocusScope.of(context).unfocus();
    final draft = _applied.copy();
    setState(() => _showing = true);
    final applied = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      constraints: const BoxConstraints(maxWidth: 480),
      backgroundColor: Colors.transparent,
      barrierColor: const Color(0x8C0D0D14),
      builder: (_) => PizzaFilters(
        draft: draft,
        resultCount: (value) => _matches(value).length,
      ),
    );
    if (!mounted) return;
    setState(() {
      _showing = false;
      if (applied == true) _applied = draft;
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final darkAr = !en && p.dark;
    final prompt = bbCopy(context, 'ابحث عن بيتزا...', 'Search pizza...');
    final matches = _matches(_applied);
    final heroTop = widget.preview ? 0.0 : -27.0;
    Widget result(int i, {bool showcase = false}) => _PizzaCard(
      showcase: showcase,
      index: i,
      onTap: widget.onProduct == null || i != 1
          ? null
          : () => showBloomPage(context, widget.onProduct!),
    );
    return BloomPage(
      expansive: true,
      child: Stack(
        children: [
          ListView(
            controller: _scroll,
            padding: EdgeInsets.zero,
            children: [
              SizedBox(
                height: 250 + heroTop,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    BloomCrop(
                      '${homeArt}offer-pizza.jpg',
                      height: 250 + heroTop,
                    ),
                    DecoratedBox(
                      decoration: BoxDecoration(
                        gradient: LinearGradient(
                          begin: en
                              ? Alignment.centerLeft
                              : Alignment.centerRight,
                          end: en
                              ? Alignment.centerRight
                              : Alignment.centerLeft,
                          colors: const [
                            Color(0xD91F0D08),
                            Color(0x331F0D08),
                            Color(0x1A000000),
                          ],
                          stops: const [0, .6, 1],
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
                      top: heroTop + 45,
                      child: _heroButton(
                        p,
                        glyph: darkAr ? 'dark-ar-results-back' : 'results-back',
                        flip: !en && !darkAr,
                        label: bbCopy(context, 'رجوع', 'Back'),
                        onTap: () => Navigator.of(context).maybePop(),
                      ),
                    ),
                    PositionedDirectional(
                      end: 20,
                      top: heroTop + 117,
                      child: _heroButton(
                        p,
                        glyph: darkAr
                            ? 'dark-ar-results-heart'
                            : 'results-heart',
                        label: bbCopy(context, 'المفضلة', 'Favorite'),
                      ),
                    ),
                    if (_showing)
                      PositionedDirectional(
                        start: 20,
                        top: heroTop + 100,
                        child: _heroButton(
                          p,
                          glyph: darkAr
                              ? 'dark-ar-results-filterPizza'
                              : 'filters-pizza',
                        ),
                      ),
                    PositionedDirectional(
                      start: en ? 18 : 24,
                      top: heroTop + (_showing ? 132 : 122),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        spacing: 4,
                        children: [
                          Semantics(
                            header: true,
                            child: Text(
                              bbCopy(context, 'البيتزا', 'Pizza'),
                              style: bbText(
                                28,
                                Colors.white,
                                weight: 800,
                                line: 40,
                              ),
                            ),
                          ),
                          Text(
                            bbCopy(
                              context,
                              'مجموعة متنوعة من البيتزا\nمن أفضل المطاعم',
                              'A variety of pizzas\nfrom the best restaurants',
                            ),
                            style: bbText(14, Colors.white, line: 20),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              Transform.translate(
                offset: const Offset(0, -12),
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: p.background,
                    borderRadius: const BorderRadius.vertical(
                      top: Radius.circular(24),
                    ),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(20, 20, 20, 109),
                    child: Column(
                      children: [
                        SizedBox(
                          height: 54,
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            spacing: 12,
                            children: [
                              Expanded(
                                child: Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 16,
                                  ),
                                  decoration: BoxDecoration(
                                    color: p.background,
                                    border: Border.all(color: p.border),
                                    borderRadius: BorderRadius.circular(20),
                                    boxShadow: bbShadow,
                                  ),
                                  child: Row(
                                    spacing: 10,
                                    children: [
                                      BloomGlyph(
                                        'results-search',
                                        size: 22,
                                        color: p.text,
                                      ),
                                      Expanded(
                                        child: TextField(
                                          textInputAction:
                                              TextInputAction.search,
                                          controller: _query,
                                          onChanged: (_) => setState(() {}),
                                          onSubmitted: (_) =>
                                              FocusScope.of(context).unfocus(),
                                          style: bbText(14, p.text, line: 20),
                                          cursorColor: p.brand,
                                          decoration: InputDecoration(
                                            isCollapsed: true,
                                            border: InputBorder.none,
                                            hintText: prompt,
                                            hintStyle: bbText(
                                              14,
                                              p.muted,
                                              line: 20,
                                            ),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                              SizedBox(
                                width: 54,
                                child: BloomAction(
                                  label: bbCopy(
                                    context,
                                    'الفلترة والترتيب',
                                    'Sort and filter',
                                  ),
                                  onTap: _filter,
                                  color: p.wash,
                                  child: Center(
                                    child: BloomGlyph(
                                      'results-filter',
                                      size: 22,
                                      color: p.brandText,
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 16),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              bbCopy(
                                context,
                                'النتائج: ${matches.length}',
                                'Results: ${matches.length}',
                              ),
                              style: bbText(14, p.text, weight: 700, line: 20),
                            ),
                            Text(
                              bbCopy(context, 'القائمة التجريبية', 'Demo menu'),
                              style: bbText(13, p.secondary, line: 20),
                            ),
                          ],
                        ),
                        if (matches.isEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: 18),
                            child: Column(
                              children: [
                                Text(
                                  bbCopy(
                                    context,
                                    'ما في بيتزا بتطابق بحثك أو الفلاتر',
                                    'No pizza matches your search or filters',
                                  ),
                                  textAlign: TextAlign.center,
                                  style: bbText(
                                    16,
                                    p.text,
                                    weight: 700,
                                    line: 22,
                                  ),
                                ),
                                TextButton(
                                  onPressed: () => setState(() {
                                    _query.clear();
                                    _applied.clear();
                                  }),
                                  child: Text(
                                    bbCopy(
                                      context,
                                      'إعادة ضبط البحث والفلاتر',
                                      'Reset search and filters',
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        LayoutBuilder(
                          builder: (context, constraints) {
                            final width = constraints.maxWidth;
                            final maxColumns = width >= 1110
                                ? 3
                                : (width >= 600 ? 2 : 1);
                            final columns = matches.isEmpty
                                ? 1
                                : matches.length.clamp(1, maxColumns);
                            final cardWidth =
                                ((width - 16 * (columns - 1)) / columns)
                                    .clamp(0, 760)
                                    .toDouble();
                            return Padding(
                              padding: EdgeInsets.only(
                                top: matches.isEmpty ? 0 : 16,
                              ),
                              child: Wrap(
                                alignment: WrapAlignment.center,
                                spacing: 16,
                                runSpacing: 16,
                                children: [
                                  for (final index in matches)
                                    SizedBox(
                                      width: cardWidth,
                                      child: result(
                                        index,
                                        showcase: width >= 1110,
                                      ),
                                    ),
                                ],
                              ),
                            );
                          },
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
            child: BloomNav(
              preview: widget.preview,
              count: widget.cartCount,
              enabledTabs: const {BloomTab.cart},
              onTab: widget.onCart == null
                  ? null
                  : (_) => showBloomPage(context, widget.onCart!),
              onActive: () =>
                  Navigator.of(context).popUntil((route) => route.isFirst),
            ),
          ),
        ],
      ),
    );
  }

  Widget _heroButton(
    BloomColors p, {
    required String glyph,
    bool flip = false,
    String? label,
    VoidCallback? onTap,
  }) => SizedBox.square(
    dimension: 48,
    child: BloomAction(
      label: label,
      onTap: onTap,
      radius: 16,
      color: _showing && p.dark ? p.background : const Color(0xE6FFFFFF),
      child: Center(
        child: BloomGlyph(
          glyph,
          size: 22,
          flip: flip,
          color: glyph.contains('Pizza') || glyph.startsWith('filters')
              ? null
              : (_showing && p.dark ? p.text : const Color(0xFF111827)),
        ),
      ),
    ),
  );
}

class _PizzaCard extends StatelessWidget {
  const _PizzaCard({required this.index, required this.showcase, this.onTap});
  final bool showcase;
  final int index;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final r = _cards[index];
    final details = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 6,
      children: [
        Row(
          spacing: 5,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 2,
                children: [
                  Text(
                    en ? r.enMaker : r.arMaker,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: bbText(14, p.text, weight: 700, line: 20),
                  ),
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      spacing: 3,
                      children: [
                        const BloomGlyph('results-star', size: 13),
                        Text(
                          r.rating,
                          style: bbText(12, p.secondary, line: 16),
                        ),
                        Text('|', style: bbText(12, p.border)),
                        BloomGlyph('results-clock', size: 13, color: p.text),
                        Text(
                          '${r.time} ${en ? 'min' : 'دقيقة'}',
                          textDirection: TextDirection.ltr,
                          style: bbText(12, p.secondary, line: 16),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Container(
              width: 44,
              height: 44,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(16),
                color: [
                  p.brand,
                  p.dark ? p.wash : const Color(0xFFFAF2E3),
                  const Color(0xFFF5731A),
                ][index],
              ),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  if (index != 1)
                    BloomGlyph(
                      index == 0 ? 'results-pizza' : 'results-home',
                      size: 14,
                    ),
                  Text(
                    [
                      'Pizza\nHub',
                      'Italiano',
                      en ? 'Home kitchen' : 'أكلات بيت',
                    ][index],
                    textAlign: TextAlign.center,
                    style: bbText(
                      index == 0 ? 9 : 8,
                      index == 1 ? p.brandText : Colors.white,
                      weight: 700,
                      line: 10,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        Text(
          en ? r.en : r.ar,
          maxLines: en && index == 2 ? 2 : 1,
          overflow: TextOverflow.ellipsis,
          style: bbText(17, p.text, weight: 700, line: 24),
        ),
        SizedBox(
          height: index == 2 && !en ? 16 : 32,
          child: Text(
            en ? r.enDesc : r.arDesc,
            maxLines: index == 2 && !en ? 1 : 2,
            overflow: TextOverflow.ellipsis,
            style: bbText(12, p.muted, line: 16),
          ),
        ),
        Row(
          mainAxisAlignment: MainAxisAlignment.end,
          spacing: 4,
          children: [
            if (onTap == null)
              Flexible(
                child: Text(
                  bbCopy(context, 'معاينة فقط', 'Preview only'),
                  textAlign: TextAlign.end,
                  style: bbText(12, p.secondary, line: 16),
                ),
              ),
            Text(
              '${r.price} ₪',
              textDirection: TextDirection.ltr,
              style: bbText(16, p.brandText, weight: 700, line: 22),
            ),
            if (onTap != null)
              Container(
                width: 34,
                height: 34,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: p.brand,
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.arrow_forward,
                  color: Colors.white,
                  size: 18,
                ),
              ),
          ],
        ),
      ],
    );
    Widget photo(double width) => SizedBox(
      width: showcase
          ? double.infinity
          : (width * (en ? .40 : .37)).clamp(0, 128).toDouble(),
      height: showcase ? 220 : 118,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(16),
        child: Stack(
          fit: StackFit.expand,
          children: [
            BloomCrop(r.photo, height: showcase ? 220 : 118),
            PositionedDirectional(
              start: 8,
              top: 8,
              child: Container(
                width: 30,
                height: 30,
                alignment: Alignment.center,
                decoration: const BoxDecoration(
                  color: Color(0x40000000),
                  shape: BoxShape.circle,
                ),
                child: const BloomGlyph('results-cardHeart', size: 16),
              ),
            ),
            if (index == 2)
              PositionedDirectional(
                end: 6,
                bottom: 6,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: p.background,
                    borderRadius: BorderRadius.circular(99),
                  ),
                  child: Row(
                    spacing: 4,
                    children: [
                      const BloomGlyph('results-homeTag', size: 12),
                      Text(
                        bbCopy(context, 'أعمال بيت', 'Home kitchens'),
                        style: bbText(11, p.text, line: 16),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
    return BloomAction(
      radius: 24,
      color: p.background,
      border: p.dark ? p.border : null,
      shadow: p.dark ? [] : bbShadow,
      label: en ? r.en : r.ar,
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: LayoutBuilder(
          builder: (context, constraints) {
            final image = photo(constraints.maxWidth);
            return showcase
                ? Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    spacing: 14,
                    children: [image, details],
                  )
                : Row(
                    textDirection: en ? TextDirection.rtl : TextDirection.ltr,
                    spacing: 12,
                    children: [
                      Expanded(child: details),
                      image,
                    ],
                  );
          },
        ),
      ),
    );
  }
}

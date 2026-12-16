import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../home/home_feed.dart';

const _trending = [
  ('١', 'برجر', '+٢٣٪ هالأسبوع', 'Burger', '+23% this week', 25.0),
  (
    '٢',
    'شاورما دجاج',
    'الأكثر طلبًا بالليل',
    'Chicken Shawarma',
    'Most ordered at night',
    28.0,
  ),
  ('٣', 'رامن', 'جديد بحيّك', 'Ramen', 'New nearby', 31.0),
  ('٤', 'كنافة نابلسية', 'بوقت الحلو', 'Nablusi Kunafa', 'Dessert time', 28.0),
  ('٥', 'سلطة سيزر', 'خيار خفيف', 'Caesar Salad', 'Light option', 28.0),
];

const _searchCategories = [
  ('برجر', 'Burger', '${homeArt}category-burger.png', true),
  ('شاورما', 'Shawarma', '${homeArt}kitchen-souad.jpg', false),
  ('بيتزا', 'Pizza', '${homeArt}category-pizza.png', true),
  ('آسيوي', 'Asian', '${homeArt}restaurant-ramen.png', false),
  ('حلويات', 'Desserts', 'assets/figma/search/dessert.png', false),
];

const _viewed = [
  (
    'رامن هاوس',
    'Ramen House',
    '4.8 • ٢٥ د',
    '4.8 • 25 min',
    '${homeArt}restaurant-ramen.png',
    true, // Arabic Light prototype links this tile.
  ),
  (
    'بيتزا نابولي',
    'Napoli Pizza',
    '4.6 • ٣٠ د',
    '4.6 • 30 min',
    'assets/figma/search/napoli.jpg',
    false,
  ),
];

/// Search boards 227:844 / 357:2256 / 338:2157 / 342:2876.
class SearchScreen extends StatefulWidget {
  const SearchScreen({
    super.key,
    required this.preview,
    required this.onEmpty,
    this.onPizza,
    this.onRestaurant,
  });
  final bool preview;
  final WidgetBuilder onEmpty;
  final WidgetBuilder? onPizza, onRestaurant;
  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  final _query = TextEditingController();
  final _focus = FocusNode();
  List<String>? _recent;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _recent ??= Directionality.of(context) == TextDirection.ltr
        ? ['Margherita Pizza', 'Kunafa', 'Shawarma', 'Ramen']
        : ['كنافة', 'شاورما', 'رامن', 'بيتزا مارغريتا'];
  }

  @override
  void dispose() {
    _query.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _select(String value) {
    _query.value = TextEditingValue(
      text: value,
      selection: TextSelection.collapsed(offset: value.length),
    );
    _focus.requestFocus();
  }

  void _open(WidgetBuilder builder) {
    _focus.unfocus();
    showBloomPage(context, builder);
  }

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final border = p.dark ? p.border : const Color(0xFFF3F4F6);
    final prompt = bbCopy(context, 'شو نفسك تاكل؟', 'What are you craving?');
    final recent = _recent!;
    final openPizza = widget.onPizza == null
        ? null
        : () => _open(widget.onPizza!);
    final openRestaurant = widget.onRestaurant == null
        ? null
        : () => _open(widget.onRestaurant!);
    return BloomPage(
      child: Stack(
        children: [
          Column(
            children: [
              BloomPageTitle(
                title: bbCopy(context, 'بحث', 'Search'),
                preview: widget.preview,
                backGlyph: 'search-back',
                flipBack: en,
                border: border,
                titleShift: en ? -20.5 : 4.5,
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
                child: Container(
                  height: 48,
                  padding: const EdgeInsets.symmetric(horizontal: 15),
                  decoration: BoxDecoration(
                    color: p.elevated,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: border),
                  ),
                  child: Row(
                    spacing: 10,
                    children: [
                      BloomGlyph(
                        'search-magnifier',
                        size: 20,
                        color: p.brandText,
                      ),
                      Expanded(
                        child: Padding(
                          padding: const EdgeInsetsDirectional.only(start: 10),
                          child: TextField(
                            key: const ValueKey('search-query'),
                            focusNode: _focus,
                            controller: _query,
                            textInputAction: TextInputAction.search,
                            style: bbText(14, p.text, line: 20),
                            cursorColor: p.brand,
                            decoration: InputDecoration(
                              hintText: prompt,
                              hintStyle: bbText(14, p.muted, line: 20),
                              border: InputBorder.none,
                              isCollapsed: true,
                            ),
                            onSubmitted: (query) {
                              if (query.trim().isNotEmpty) {
                                _open(widget.onEmpty);
                              }
                            },
                          ),
                        ),
                      ),
                      // The English light source wires the mic to the
                      // fixed no-results example; other variants keep it
                      // inactive until their boards are verified.
                      BloomAction(
                        onTap: en ? () => _open(widget.onEmpty) : null,
                        radius: 99,
                        label: bbCopy(context, 'البحث الصوتي', 'Voice search'),
                        child: BloomGlyph(
                          'search-mic',
                          size: 20,
                          color: p.muted,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(20, 6, 20, 40),
                  children: [
                    if (recent.isNotEmpty) ...[
                      _SearchHeading(
                        bbCopy(
                          context,
                          'عمليات البحث الأخيرة',
                          'Recent searches',
                        ),
                        action: BloomAction(
                          // Verified inactive on the English light board;
                          // Arabic boards keep local removal until verified.
                          onTap: en ? null : () => setState(recent.clear),
                          radius: 6,
                          child: Text(
                            bbCopy(context, 'مسح الكل', 'Clear all'),
                            style: bbText(
                              12,
                              p.brandText,
                              weight: 700,
                              line: 16,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 24),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          for (final word in recent)
                            DecoratedBox(
                              decoration: BoxDecoration(
                                color: p.elevated,
                                borderRadius: BorderRadius.circular(99),
                              ),
                              child: SizedBox(
                                height: 32,
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    BloomAction(
                                      onTap: () => _select(word),
                                      child: Padding(
                                        padding:
                                            const EdgeInsetsDirectional.only(
                                              start: 12,
                                              end: 5,
                                              top: 5,
                                              bottom: 5,
                                            ),
                                        child: Row(
                                          mainAxisSize: MainAxisSize.min,
                                          spacing: 6,
                                          children: [
                                            BloomGlyph(
                                              'search-recent',
                                              size: 14,
                                              color: p.muted,
                                            ),
                                            Text(
                                              word,
                                              style: bbText(
                                                12,
                                                p.text,
                                                weight: 700,
                                                line: 16,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ),
                                    BloomAction(
                                      // Inactive on the verified English
                                      // light board; Arabic stays local.
                                      onTap: en
                                          ? null
                                          : () => setState(
                                              () => recent.remove(word),
                                            ),
                                      radius: 99,
                                      label:
                                          '${bbCopy(context, 'حذف', 'Remove')} $word',
                                      child: Padding(
                                        padding:
                                            const EdgeInsetsDirectional.only(
                                              end: 10,
                                              start: 4,
                                              top: 8,
                                              bottom: 8,
                                            ),
                                        child: BloomGlyph(
                                          'search-remove',
                                          size: 12,
                                          color: p.muted,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 24),
                    ],
                    _SearchHeading(
                      bbCopy(context, 'الأكثر بحثًا بحيّك', 'Trending nearby'),
                    ),
                    const SizedBox(height: 24),
                    for (final (index, row) in _trending.indexed)
                      BloomAction(
                        onTap: openPizza,
                        radius: 12,
                        child: SizedBox(
                          height: 56,
                          child: Row(
                            spacing: 12,
                            children: [
                              Container(
                                width: en ? 27 : row.$6,
                                height: 28,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: index < 3 ? p.wash : p.elevated,
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Text(
                                  en ? '${index + 1}' : row.$1,
                                  style: bbText(
                                    14,
                                    index < 3 ? p.brandText : p.secondary,
                                    weight: 700,
                                    line: 20,
                                  ),
                                ),
                              ),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    Text(
                                      en ? row.$4 : row.$2,
                                      style: bbText(
                                        14,
                                        p.text,
                                        weight: 700,
                                        line: 20,
                                      ),
                                    ),
                                    Text(
                                      en ? row.$5 : row.$3,
                                      style: bbText(12, p.muted, line: 16),
                                    ),
                                  ],
                                ),
                              ),
                              BloomGlyph(
                                'search-trend',
                                size: 18,
                                color: p.dark ? const Color(0xFF6EE7A0) : null,
                              ),
                            ],
                          ),
                        ),
                      ),
                    const SizedBox(height: 24),
                    _SearchHeading(
                      bbCopy(context, 'تصفّح حسب الصنف', 'Browse by category'),
                    ),
                    const SizedBox(height: 24),
                    SizedBox(
                      height: 82,
                      child: ListView.separated(
                        scrollDirection: Axis.horizontal,
                        itemCount: _searchCategories.length,
                        separatorBuilder: (_, _) => const SizedBox(width: 12),
                        itemBuilder: (context, index) {
                          final (ar, english, image, inset) =
                              _searchCategories[index];
                          return SizedBox(
                            width: 60,
                            child: BloomAction(
                              onTap: openPizza,
                              radius: 20,
                              child: Column(
                                spacing: 6,
                                children: [
                                  ClipOval(
                                    child: ColoredBox(
                                      color: inset ? p.elevated : p.background,
                                      child: SizedBox.square(
                                        dimension: 60,
                                        child: Padding(
                                          padding: EdgeInsets.all(
                                            inset ? 5 : 0,
                                          ),
                                          child: Image.asset(
                                            image,
                                            fit: inset
                                                ? BoxFit.contain
                                                : BoxFit.cover,
                                            excludeFromSemantics: true,
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                  Text(
                                    en ? english : ar,
                                    maxLines: 1,
                                    style: bbText(12, p.text, line: 16),
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                    const SizedBox(height: 24),
                    _SearchHeading(
                      bbCopy(context, 'شفتها مؤخرًا', 'Recently viewed'),
                    ),
                    const SizedBox(height: 24),
                    Row(
                      spacing: 10,
                      children: [
                        for (final item in _viewed)
                          Expanded(
                            child: BloomAction(
                              onTap: en || p.dark || item.$6
                                  ? openRestaurant
                                  : null,
                              color: p.elevated,
                              child: Padding(
                                padding: const EdgeInsets.all(8),
                                child: Row(
                                  spacing: 10,
                                  children: [
                                    ClipRRect(
                                      borderRadius: BorderRadius.circular(12),
                                      child: Image.asset(
                                        item.$5,
                                        width: 48,
                                        height: 48,
                                        fit: BoxFit.cover,
                                        excludeFromSemantics: true,
                                      ),
                                    ),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            en ? item.$2 : item.$1,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: bbText(
                                              14,
                                              p.text,
                                              weight: 700,
                                              line: 20,
                                            ),
                                          ),
                                          Row(
                                            spacing: 4,
                                            children: [
                                              const BloomGlyph(
                                                'search-rating',
                                                size: 11,
                                              ),
                                              Flexible(
                                                child: Text(
                                                  en ? item.$4 : item.$3,
                                                  maxLines: 1,
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                  style: bbText(
                                                    12,
                                                    p.muted,
                                                    line: 16,
                                                  ),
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
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (widget.preview) const BloomHomeIndicator(),
        ],
      ),
    );
  }
}

class _SearchHeading extends StatelessWidget {
  const _SearchHeading(this.title, {this.action});
  final String title;
  final Widget? action;
  @override
  Widget build(BuildContext context) => Row(
    mainAxisAlignment: MainAxisAlignment.spaceBetween,
    children: [
      Semantics(
        header: true,
        child: Text(
          title,
          style: bbText(
            17,
            BloomColors.of(context).text,
            weight: 700,
            line: 24,
          ),
        ),
      ),
      ?action,
    ],
  );
}

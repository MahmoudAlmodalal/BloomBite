import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../commerce/demo_cart.dart';

const _restaurantAr = 'سامبورو رامن';
const _restaurantEn = 'Samboro Ramen';
const _restaurantPhoto = 'assets/figma/home/restaurant-ramen.png';

/// Search only the local items that have a matching action in the prototype.
const _catalog = [
  (dish: DemoDish.pizza, aliases: ['مارغريتا', 'مارجريتا', 'مارغريتا بيتزا']),
  (dish: DemoDish.burger, aliases: ['hamburger', 'برغر', 'برغر كلاسيك']),
  (dish: DemoDish.pasta, aliases: ['مكرونة', 'معكرونة', 'اسباغيتي']),
  (dish: null, aliases: ['Ramen House', 'رامن هاوس']),
];

String _normalise(String value) => value
    .toLowerCase()
    .replaceAll(RegExp(r'[\u0640\u064B-\u065F\u0670]'), '')
    .replaceAll(RegExp('[إأآٱ]'), 'ا')
    .replaceAll('ى', 'ي')
    .replaceAll(RegExp(r'[\s\u060C,]+'), ' ')
    .trim();

class SearchScreen extends StatefulWidget {
  const SearchScreen({
    super.key,
    required this.preview,
    required this.onCategories,
    required this.onProduct,
    required this.onRestaurant,
    required this.onQuickAdd,
    this.initialQuery = '',
  });

  final bool preview;
  final String initialQuery;
  final WidgetBuilder onCategories, onProduct, onRestaurant;
  final ValueChanged<DemoDish> onQuickAdd;

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  late final _query = TextEditingController(text: widget.initialQuery);
  final _focus = FocusNode();
  final _recent = <String>[];

  @override
  void dispose() {
    _query.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _submit(String value) {
    final term = value.trim();
    if (_normalise(term).isEmpty) return;
    setState(() {
      _recent.removeWhere((item) => _normalise(item) == _normalise(term));
      _recent.insert(0, term);
      if (_recent.length > 5) _recent.removeLast();
    });
    _focus.unfocus();
  }

  void _setQuery(String term) {
    _query.value = TextEditingValue(
      text: term,
      selection: TextSelection.collapsed(offset: term.length),
    );
    _submit(term);
  }

  void _open(WidgetBuilder page) {
    _focus.unfocus();
    showBloomPage(context, page);
  }

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final browse = bbCopy(context, 'تصفّح كل الأصناف', 'Browse all categories');
    return BloomPage(
      expansive: true,
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 1040),
          child: Stack(
            children: [
              Column(
                children: [
                  BloomPageTitle(
                    title: bbCopy(context, 'بحث', 'Search'),
                    preview: widget.preview,
                    backGlyph: 'search-back',
                    flipBack: Directionality.of(context) == TextDirection.ltr,
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
                    child: ValueListenableBuilder(
                      valueListenable: _query,
                      builder: (context, value, _) => TextField(
                        key: const ValueKey('search-query'),
                        focusNode: _focus,
                        controller: _query,
                        textInputAction: TextInputAction.search,
                        onSubmitted: _submit,
                        maxLength: 120,
                        cursorColor: p.brand,
                        style: bbText(16, p.text, line: 22),
                        decoration: InputDecoration(
                          counterText: '',
                          hintText: bbCopy(
                            context,
                            'شو نفسك تاكل؟',
                            'What are you craving?',
                          ),
                          hintStyle: bbText(15, p.secondary, line: 22),
                          prefixIcon: Padding(
                            padding: const EdgeInsets.all(14),
                            child: BloomGlyph(
                              'search-magnifier',
                              size: 20,
                              color: p.brandText,
                            ),
                          ),
                          suffixIcon: value.text.isEmpty
                              ? null
                              : IconButton(
                                  tooltip: bbCopy(
                                    context,
                                    'مسح البحث',
                                    'Clear search',
                                  ),
                                  onPressed: _query.clear,
                                  icon: BloomGlyph(
                                    'search-remove',
                                    size: 17,
                                    color: p.secondary,
                                  ),
                                ),
                          filled: true,
                          fillColor: p.elevated,
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(18),
                          ),
                          enabledBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(18),
                            borderSide: BorderSide(color: p.border),
                          ),
                          focusedBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(18),
                            borderSide: BorderSide(
                              color: p.brandText,
                              width: 2,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                  Expanded(
                    child: ValueListenableBuilder(
                      valueListenable: _query,
                      builder: (context, value, _) {
                        final query = value.text.trim();
                        final normalized = _normalise(query);
                        final searching = normalized.isNotEmpty;
                        final terms = normalized.split(' ');
                        final matches = _catalog.where((entry) {
                          if (!searching) return true;
                          final dish = entry.dish;
                          final keywords = _normalise(
                            [
                              dish?.en ?? _restaurantEn,
                              dish?.ar ?? _restaurantAr,
                              ...entry.aliases,
                            ].join(' '),
                          );
                          return terms.every(keywords.contains);
                        }).toList();
                        return ListView(
                          key: ValueKey(searching),
                          keyboardDismissBehavior:
                              ScrollViewKeyboardDismissBehavior.onDrag,
                          padding: const EdgeInsets.fromLTRB(20, 10, 20, 44),
                          children: [
                            if (!searching && _recent.isNotEmpty) ...[
                              Row(
                                mainAxisAlignment:
                                    MainAxisAlignment.spaceBetween,
                                children: [
                                  Flexible(
                                    child: _Heading(
                                      bbCopy(
                                        context,
                                        'عمليات البحث الأخيرة',
                                        'Recent searches',
                                      ),
                                    ),
                                  ),
                                  TextButton(
                                    onPressed: () => setState(_recent.clear),
                                    child: Text(
                                      bbCopy(context, 'مسح الكل', 'Clear all'),
                                    ),
                                  ),
                                ],
                              ),
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                children: [
                                  for (final term in _recent)
                                    ActionChip(
                                      label: Text(
                                        term,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                      onPressed: () => _setQuery(term),
                                    ),
                                ],
                              ),
                              const SizedBox(height: 24),
                            ],
                            if (matches.isEmpty)
                              _NoMatches(
                                query: query,
                                browse: browse,
                                onBrowse: () => _open(widget.onCategories),
                              )
                            else ...[
                              Semantics(
                                liveRegion: searching,
                                child: _Heading(
                                  searching
                                      ? bbCopy(
                                          context,
                                          'نتائج البحث',
                                          'Search results',
                                        )
                                      : bbCopy(
                                          context,
                                          'جرّب من القائمة',
                                          'Explore the menu',
                                        ),
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                bbCopy(
                                  context,
                                  'البحث ضمن القائمة التجريبية فقط',
                                  'Search covers the demo menu only',
                                ),
                                style: bbText(14, p.secondary, line: 20),
                              ),
                              const SizedBox(height: 18),
                              LayoutBuilder(
                                builder: (context, constraints) {
                                  final columns = constraints.maxWidth >= 690
                                      ? 2
                                      : 1;
                                  return Wrap(
                                    spacing: 14,
                                    runSpacing: 14,
                                    children: [
                                      for (final entry in matches)
                                        SizedBox(
                                          width:
                                              (constraints.maxWidth -
                                                  14 * (columns - 1)) /
                                              columns,
                                          child: _ResultCard(
                                            dish: entry.dish,
                                            onAction: switch (entry.dish) {
                                              null => () => _open(
                                                widget.onRestaurant,
                                              ),
                                              DemoDish.pizza => () => _open(
                                                widget.onProduct,
                                              ),
                                              final dish => () {
                                                _focus.unfocus();
                                                widget.onQuickAdd(dish);
                                              },
                                            },
                                          ),
                                        ),
                                    ],
                                  );
                                },
                              ),
                              const SizedBox(height: 16),
                              Align(
                                alignment: AlignmentDirectional.centerStart,
                                child: TextButton(
                                  onPressed: () => _open(widget.onCategories),
                                  child: Text(browse),
                                ),
                              ),
                            ],
                          ],
                        );
                      },
                    ),
                  ),
                ],
              ),
              if (widget.preview) const BloomHomeIndicator(),
            ],
          ),
        ),
      ),
    );
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.label);
  final String label;

  @override
  Widget build(BuildContext context) => Semantics(
    header: true,
    child: Text(
      label,
      style: bbText(20, BloomColors.of(context).text, weight: 800, line: 28),
    ),
  );
}

class _ResultCard extends StatelessWidget {
  const _ResultCard({required this.dish, required this.onAction});
  final DemoDish? dish;
  final VoidCallback onAction;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final title =
        dish?.label(english: en) ??
        bbCopy(context, _restaurantAr, _restaurantEn);
    final action = switch (dish) {
      null => bbCopy(context, 'عرض المطعم', 'View restaurant'),
      DemoDish.pizza => bbCopy(context, 'اختيار الإضافات', 'Customize pizza'),
      _ => bbCopy(context, 'أضف إلى السلة', 'Add to cart'),
    };
    final label = switch (dish) {
      null => en ? 'View $title' : 'عرض $title',
      DemoDish.pizza => en ? 'Customize $title' : 'اختيار إضافات $title',
      _ => en ? 'Add $title to cart' : 'أضف $title إلى السلة',
    };
    return DecoratedBox(
      decoration: BoxDecoration(
        color: p.elevated,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: p.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Row(
          spacing: 12,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: Image.asset(
                dish?.photo ?? _restaurantPhoto,
                width: 72,
                height: 88,
                fit: BoxFit.cover,
                excludeFromSemantics: true,
              ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 5,
                children: [
                  Text(title, style: bbText(16, p.text, weight: 800, line: 22)),
                  if (dish case final item?)
                    Text(
                      '₪${item.price}',
                      textDirection: TextDirection.ltr,
                      style: bbText(14, p.brandText, weight: 700, line: 20),
                    )
                  else
                    Text(
                      bbCopy(
                        context,
                        'مطعم • قائمة تجريبية',
                        'Restaurant · Demo menu',
                      ),
                      style: bbText(13, p.secondary, line: 20),
                    ),
                  Semantics(
                    container: true,
                    child: BloomAction(
                      label: label,
                      onTap: onAction,
                      radius: 14,
                      color: p.wash,
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(minHeight: 44),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 9,
                          ),
                          child: Text(
                            action,
                            style: bbText(
                              13,
                              p.brandText,
                              weight: 700,
                              line: 20,
                            ),
                          ),
                        ),
                      ),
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

class _NoMatches extends StatelessWidget {
  const _NoMatches({
    required this.query,
    required this.browse,
    required this.onBrowse,
  });
  final String query, browse;
  final VoidCallback onBrowse;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: p.elevated,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: p.border),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 26),
        child: Column(
          spacing: 12,
          children: [
            BloomGlyph('search-magnifier', size: 30, color: p.brandText),
            Semantics(
              liveRegion: true,
              header: true,
              child: Text(
                bbCopy(
                  context,
                  'ما لقينا نتائج لـ «\u2068$query\u2069»',
                  'No results for “\u2068$query\u2069”',
                ),
                textAlign: TextAlign.center,
                style: bbText(20, p.text, weight: 800, line: 28),
              ),
            ),
            Text(
              bbCopy(
                context,
                'جرّب اسم وجبة ثانية من القائمة التجريبية، مثل بيتزا أو برجر.',
                'Try another item in the demo menu, such as pizza or burger.',
              ),
              textAlign: TextAlign.center,
              style: bbText(14, p.secondary, line: 20),
            ),
            TextButton(onPressed: onBrowse, child: Text(browse)),
          ],
        ),
      ),
    );
  }
}

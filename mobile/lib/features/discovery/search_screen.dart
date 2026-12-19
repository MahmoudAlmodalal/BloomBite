import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../catalog/catalog_menu.dart';
import '../commerce/demo_cart.dart';
import '../identity/customer_session.dart';
import 'discovery_repository.dart';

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

String _searchTerm(String value) =>
    value.trim().replaceAll(RegExp(r'\s+'), ' ');

class SearchScreen extends StatefulWidget {
  const SearchScreen({
    super.key,
    required this.preview,
    required this.onCategories,
    required this.onProduct,
    required this.onRestaurant,
    required this.onQuickAdd,
    this.initialQuery = '',
    this.repository,
    this.session,
  });

  final bool preview;
  final String initialQuery;
  final WidgetBuilder onCategories, onProduct, onRestaurant;
  final ValueChanged<DemoDish> onQuickAdd;
  final DiscoveryRepository? repository;
  final CustomerSession? session;

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  late final _query = TextEditingController(text: widget.initialQuery);
  final _focus = FocusNode();
  final _recent = <String>[];
  Timer? _debounce;
  int _generation = 0;
  bool _ensuring = false;
  bool _liveLoading = false;
  bool _liveFailed = false;
  List<DiscoveryTarget>? _liveResults;

  bool get _isLive => widget.repository != null;

  @override
  void initState() {
    super.initState();
    if (_isLive) {
      _query.addListener(_onQueryChanged);
      widget.session?.destination.addListener(_onDestinationChanged);
      if (_searchTerm(_query.text).isNotEmpty) _liveLoading = true;
      unawaited(_prepareLive());
    }
  }

  @override
  void dispose() {
    _debounce?.cancel();
    if (_isLive) {
      _query.removeListener(_onQueryChanged);
      widget.session?.destination.removeListener(_onDestinationChanged);
    }
    _query.dispose();
    _focus.dispose();
    super.dispose();
  }

  Future<void> _prepareLive() async {
    _ensuring = true;
    try {
      await widget.session?.ensureDestination();
    } catch (_) {
      // Search remains usable without a selected destination.
    }
    if (!mounted) return;
    _ensuring = false;
    final term = _searchTerm(_query.text);
    if (term.isNotEmpty) {
      await _searchLive(term);
    }
  }

  void _onDestinationChanged() {
    if (_ensuring) return;
    final term = _query.text.trim();
    if (term.isNotEmpty) unawaited(_searchLive(term));
  }

  void _onQueryChanged() {
    if (!_isLive) return;
    _debounce?.cancel();
    final term = _searchTerm(_query.text);
    if (term.isEmpty) {
      _generation++;
      setState(() {
        _liveLoading = false;
        _liveFailed = false;
        _liveResults = null;
      });
      return;
    }
    setState(() {
      _liveLoading = true;
      _liveFailed = false;
      _liveResults = null;
    });
    _debounce = Timer(
      const Duration(milliseconds: 350),
      () => unawaited(_searchLive(term)),
    );
  }

  Future<void> _searchLive(String raw) async {
    final repository = widget.repository;
    if (repository == null || _ensuring) return;
    _debounce?.cancel();
    final term = _searchTerm(raw);
    final generation = ++_generation;
    if (term.isEmpty) {
      if (mounted) {
        setState(() {
          _liveLoading = false;
          _liveFailed = false;
          _liveResults = null;
        });
      }
      return;
    }
    if (!mounted) return;
    setState(() {
      _liveLoading = true;
      _liveFailed = false;
      _liveResults = null;
    });
    try {
      final destination = widget.session?.destination.value;
      final items = await repository.search(
        query: term,
        latitude: destination?.latitude,
        longitude: destination?.longitude,
      );
      if (!mounted ||
          generation != _generation ||
          _searchTerm(_query.text) != term) {
        return;
      }
      setState(() {
        _liveLoading = false;
        _liveFailed = false;
        _liveResults = items;
      });
    } catch (_) {
      if (!mounted ||
          generation != _generation ||
          _searchTerm(_query.text) != term) {
        return;
      }
      setState(() {
        _liveLoading = false;
        _liveFailed = true;
        _liveResults = null;
      });
    }
  }

  void _submit(String value) {
    final term = _isLive ? _searchTerm(value) : value.trim();
    if (_isLive ? term.isEmpty : _normalise(term).isEmpty) return;
    _debounce?.cancel();
    String key(String item) => _isLive ? item.toLowerCase() : _normalise(item);
    setState(() {
      _recent.removeWhere((item) => key(item) == key(term));
      _recent.insert(0, term);
      if (_recent.length > 5) _recent.removeLast();
    });
    _focus.unfocus();
    if (_isLive) unawaited(_searchLive(term));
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

  void _openTarget(DiscoveryTarget target) {
    _focus.unfocus();
    final route = switch (target) {
      DiscoveryRestaurant(:final slug) => '/restaurants/$slug',
      DiscoveryProduct(:final restaurantId, :final id) =>
        '/products/$restaurantId/$id',
    };
    Navigator.pushNamed(context, route);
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
                        maxLength: _isLive ? 80 : 120,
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
                        if (_isLive) {
                          return _buildLive(context, value.text, browse);
                        }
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

  Widget _buildLive(BuildContext context, String raw, String browse) {
    final p = BloomColors.of(context);
    final query = _searchTerm(raw);
    final searching = query.isNotEmpty;
    final results = _liveResults ?? const <DiscoveryTarget>[];
    return ListView(
      key: ValueKey('live-$searching'),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.fromLTRB(20, 10, 20, 44),
      children: [
        if (!searching && _recent.isNotEmpty) ...[
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Flexible(
                child: _Heading(
                  bbCopy(context, 'عمليات البحث الأخيرة', 'Recent searches'),
                ),
              ),
              TextButton(
                onPressed: () => setState(_recent.clear),
                child: Text(bbCopy(context, 'مسح الكل', 'Clear all')),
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
        if (!searching) ...[
          _Heading(bbCopy(context, 'جرّب من القائمة', 'Explore the menu')),
          const SizedBox(height: 6),
          Text(
            bbCopy(
              context,
              'ابحث في المطاعم والأطباق المنشورة بالعربي أو الإنجليزي.',
              'Search published restaurants and dishes in Arabic or English.',
            ),
            style: bbText(14, p.secondary, line: 20),
          ),
        ] else ...[
          Semantics(
            liveRegion: true,
            child: _Heading(
              _liveLoading
                  ? bbCopy(context, 'جارٍ البحث…', 'Searching…')
                  : _liveFailed
                  ? bbCopy(context, 'البحث غير متاح', 'Search unavailable')
                  : results.isEmpty
                  ? bbCopy(context, 'ما لقينا نتائج', 'No matches')
                  : bbCopy(context, 'نتائج البحث', 'Search results'),
            ),
          ),
          if (!_liveLoading && !_liveFailed) ...[
            const SizedBox(height: 6),
            Text(
              query.isEmpty
                  ? ''
                  : bbCopy(
                      context,
                      'نتائج من الكتالوج المنشور: ${results.length}',
                      'Published catalog results: ${results.length}',
                    ),
              style: bbText(14, p.secondary, line: 20),
            ),
            const SizedBox(height: 18),
          ] else
            const SizedBox(height: 12),
          if (_liveLoading)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 28),
              child: Center(
                child: Semantics(
                  label: bbCopy(context, 'جارٍ البحث', 'Searching'),
                  child: CircularProgressIndicator(color: p.brandText),
                ),
              ),
            )
          else if (_liveFailed)
            _LiveError(onRetry: () => unawaited(_searchLive(_query.text)))
          else if (results.isEmpty)
            _LiveNoMatches(
              query: query,
              browse: browse,
              onBrowse: () => _open(widget.onCategories),
            )
          else
            LayoutBuilder(
              builder: (context, constraints) {
                final columns = constraints.maxWidth >= 690 ? 2 : 1;
                return Wrap(
                  spacing: 14,
                  runSpacing: 14,
                  children: [
                    for (final target in results)
                      SizedBox(
                        width:
                            (constraints.maxWidth - 14 * (columns - 1)) /
                            columns,
                        child: _LiveResultCard(
                          target: target,
                          onAction: () => _openTarget(target),
                        ),
                      ),
                  ],
                );
              },
            ),
        ],
      ],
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

class _LiveResultCard extends StatelessWidget {
  const _LiveResultCard({required this.target, required this.onAction});
  final DiscoveryTarget target;
  final VoidCallback onAction;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final name = bbCopy(context, target.name.ar, target.name.en);
    final description = bbCopy(
      context,
      target.description.ar,
      target.description.en,
    );
    final DiscoveryProduct? product = switch (target) {
      DiscoveryProduct product => product,
      _ => null,
    };
    final action = target is DiscoveryRestaurant
        ? bbCopy(context, 'عرض القائمة', 'View menu')
        : bbCopy(context, 'عرض الطبق', 'View dish');
    final open = switch (target) {
      DiscoveryRestaurant(:final open) => open,
      DiscoveryProduct(:final open) => open,
    };
    final paused = switch (target) {
      DiscoveryRestaurant(:final paused) => paused,
      DiscoveryProduct(:final paused) => paused,
    };
    final soldOut = product != null && !product.inStock;
    final statuses = [
      if (!open) bbCopy(context, 'المطعم مغلق', 'Restaurant closed'),
      if (paused) bbCopy(context, 'الطلبات متوقفة مؤقتًا', 'Ordering paused'),
      if (soldOut) bbCopy(context, 'نفد المخزون', 'Sold out'),
    ];
    final baseLabel = target is DiscoveryRestaurant
        ? (en ? 'View menu: $name' : 'عرض قائمة $name')
        : (en ? 'View dish: $name' : 'عرض طبق $name');
    final label = statuses.isEmpty
        ? baseLabel
        : '$baseLabel — ${statuses.join(en ? ', ' : '، ')}';
    final key = ValueKey(
      'discovery-${target is DiscoveryRestaurant ? "restaurant" : "product"}-${target.id}',
    );
    return BloomAction(
      key: key,
      label: label,
      onTap: onAction,
      radius: 20,
      color: p.elevated,
      border: p.border,
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Row(
          spacing: 12,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: SizedBox(
                width: 72,
                height: 88,
                child: CatalogImage(url: target.imageUrl),
              ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 5,
                children: [
                  if (product != null)
                    Text(
                      bbCopy(
                        context,
                        product.restaurantName.ar,
                        product.restaurantName.en,
                      ),
                      style: bbText(12, p.secondary, weight: 700, line: 18),
                    ),
                  Text(name, style: bbText(16, p.text, weight: 800, line: 22)),
                  Text(description, style: bbText(13, p.secondary, line: 19)),
                  if (product != null)
                    Text(
                      '${product.price.amount} ${product.price.currency}',
                      textDirection: TextDirection.ltr,
                      style: bbText(14, p.brandText, weight: 700, line: 20),
                    ),
                  if (statuses.isNotEmpty)
                    Wrap(
                      spacing: 10,
                      runSpacing: 6,
                      children: [
                        for (final status in statuses)
                          Text(
                            status,
                            style: bbText(
                              13,
                              p.brandText,
                              weight: 700,
                              line: 20,
                            ),
                          ),
                      ],
                    ),
                  DecoratedBox(
                    decoration: BoxDecoration(
                      color: p.wash,
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 9,
                      ),
                      child: Text(
                        action,
                        style: bbText(13, p.brandText, weight: 700, line: 20),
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

class _LiveNoMatches extends StatelessWidget {
  const _LiveNoMatches({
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
                'جرّب اسم وجبة أو مطعم ثاني بالعربي أو الإنجليزي.',
                'Try another dish or restaurant name in Arabic or English.',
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

class _LiveError extends StatelessWidget {
  const _LiveError({required this.onRetry});
  final VoidCallback onRetry;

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
            Text(
              bbCopy(
                context,
                'البحث غير متاح حاليًا. تحقق من الاتصال وحاول مجددًا.',
                'Search is unavailable right now. Check your connection and try again.',
              ),
              textAlign: TextAlign.center,
              style: bbText(16, p.text, weight: 700, line: 23),
            ),
            BloomAction(
              onTap: onRetry,
              radius: 14,
              color: p.wash,
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 10,
                ),
                child: Text(
                  bbCopy(context, 'إعادة المحاولة', 'Try again'),
                  style: bbText(14, p.brandText, weight: 700, line: 20),
                ),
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

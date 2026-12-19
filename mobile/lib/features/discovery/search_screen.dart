import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../catalog/catalog_menu.dart';
import '../catalog/catalog_repository.dart';
import '../commerce/demo_cart.dart';
import '../commerce/live_cart.dart';
import '../favorites/favorite_button.dart';
import '../favorites/favorites_controller.dart';
import '../identity/customer_session.dart';
import 'discovery_quick_add.dart';
import 'discovery_repository.dart';
import 'search_history.dart';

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
    this.historyStore,
    this.sessionStore,
    this.favorites,
    this.catalogRepository,
    this.liveCart,
    this.cartEnabled = true,
    this.onRequireSignIn,
    this.onOpenFavorites,
  });

  final bool preview;
  final String initialQuery;
  final WidgetBuilder onCategories, onProduct, onRestaurant;
  final ValueChanged<DemoDish> onQuickAdd;
  final DiscoveryRepository? repository;
  final CustomerSession? session;
  final SearchHistoryStore? historyStore;
  final SearchSessionStore? sessionStore;
  final FavoritesController? favorites;
  final CatalogRepository? catalogRepository;
  final LiveCart? liveCart;
  final bool cartEnabled;
  final Future<void> Function(BuildContext context)? onRequireSignIn;
  final ValueChanged<BuildContext>? onOpenFavorites;

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  late final _query = TextEditingController(text: widget.initialQuery);
  final _minPriceController = TextEditingController();
  final _maxPriceController = TextEditingController();
  final _scrollController = ScrollController();
  final _focus = FocusNode();
  final _coordinator = SearchRequestCoordinator();
  late final SearchHistoryStore _historyStore =
      widget.historyStore ?? SearchHistoryStore();
  late final SearchSessionStore _sessionStore =
      widget.sessionStore ?? SearchSessionStore();
  List<String> _recent = [];
  Timer? _debounce;
  bool _ensuring = false;
  bool _destinationError = false;
  bool _liveLoading = false;
  bool _liveLoadingMore = false;
  bool _liveFailed = false;
  bool _liveLoadMoreFailed = false;
  bool _liveHasMore = false;
  int _liveTotal = 0;
  DiscoverySort _sort = DiscoverySort.relevance;
  bool _broadenCoverage = false;
  String? _minPrice;
  String? _maxPrice;
  bool _priceError = false;
  List<DiscoveryTarget>? _liveResults;

  bool get _isLive => widget.repository != null;
  bool get _hasActiveFilters =>
      _minPrice != null ||
      _maxPrice != null ||
      _sort != DiscoverySort.relevance ||
      _broadenCoverage;
  bool get _requiresDestination =>
      widget.session?.hasCustomerAccess == true &&
      !_broadenCoverage &&
      widget.session?.destination.value == null;

  @override
  void initState() {
    super.initState();
    if (_isLive) {
      unawaited(_loadHistory());
      _query.addListener(_onQueryChanged);
      widget.session?.destination.addListener(_onDestinationChanged);
      if (widget.favorites?.authenticated == true &&
          widget.favorites!.items.isEmpty &&
          !widget.favorites!.loading) {
        unawaited(widget.favorites!.load());
      }
      final initial = _searchTerm(_query.text);
      if (initial.isNotEmpty) {
        final restored = _sessionStore.read(_snapshotKey(initial));
        if (restored != null) {
          _liveResults = restored.items;
          _liveHasMore = restored.key.pagination.hasMore;
          _liveTotal =
              _parseTotal(restored.key.pagination.cursor) ??
              restored.items.length;
          _liveLoading = false;
          _liveFailed = false;
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted && _scrollController.hasClients) {
              final max = _scrollController.position.maxScrollExtent;
              _scrollController.jumpTo(restored.scrollOffset.clamp(0.0, max));
            }
          });
        } else {
          _liveLoading = true;
          unawaited(_prepareLive());
        }
      } else {
        unawaited(_prepareLive());
      }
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
    _minPriceController.dispose();
    _maxPriceController.dispose();
    _scrollController.dispose();
    _focus.dispose();
    super.dispose();
  }

  Future<void> _loadHistory() async {
    final loaded = await _historyStore.load();
    if (!mounted) return;
    setState(() => _recent = List<String>.of(loaded));
  }

  Future<void> _clearHistory() async {
    if (_isLive) await _historyStore.clear();
    if (!mounted) return;
    setState(() => _recent = []);
  }

  int? _parseTotal(String? cursor) {
    if (cursor == null || !cursor.startsWith('total:')) return null;
    return int.tryParse(cursor.substring(6));
  }

  SearchSnapshotKey _snapshotKey(String rawQuery) {
    final destination = widget.session?.destination.value;
    final point = _broadenCoverage
        ? 'all'
        : destination != null
        ? '${destination.latitude},${destination.longitude}'
        : '';
    return SearchSnapshotKey(
      query: rawQuery,
      point: point,
      filters: {
        'sort': _sort.name,
        'minPrice': ?_minPrice,
        'maxPrice': ?_maxPrice,
        if (_broadenCoverage) 'broaden': 'true',
      },
      pagination: SearchPagination(
        page: _liveResults?.length ?? 0,
        cursor: 'total:$_liveTotal',
        hasMore: _liveHasMore,
      ),
    );
  }

  Future<void> _prepareLive() async {
    _ensuring = true;
    var failedDestination = false;
    try {
      await widget.session?.ensureDestination();
    } catch (_) {
      failedDestination = _requiresDestination;
    }
    if (!mounted) return;
    _ensuring = false;
    if (failedDestination) {
      setState(() {
        _destinationError = true;
        _liveLoading = false;
        _liveFailed = _searchTerm(_query.text).isNotEmpty;
        _liveResults = null;
        _liveHasMore = false;
        _liveTotal = 0;
      });
      return;
    }
    setState(() => _destinationError = false);
    final term = _searchTerm(_query.text);
    if (term.isNotEmpty) {
      await _searchLive(term);
    }
  }

  void _onDestinationChanged() {
    if (_ensuring || _broadenCoverage) return;
    if (widget.session?.destination.value != null && _destinationError) {
      setState(() => _destinationError = false);
    }
    final term = _query.text.trim();
    if (term.isNotEmpty) unawaited(_searchLive(term));
  }

  void _onQueryChanged() {
    if (!_isLive) return;
    _debounce?.cancel();
    final term = _searchTerm(_query.text);
    if (term.isEmpty) {
      _coordinator.cancel();
      setState(() {
        _liveLoading = false;
        _liveLoadingMore = false;
        _liveFailed = false;
        _liveLoadMoreFailed = false;
        _liveHasMore = false;
        _liveTotal = 0;
        _liveResults = null;
      });
      return;
    }
    setState(() {
      _liveLoading = true;
      _liveLoadingMore = false;
      _liveFailed = false;
      _liveLoadMoreFailed = false;
      _liveHasMore = false;
      _liveTotal = 0;
      _liveResults = null;
    });
    _debounce = Timer(
      const Duration(milliseconds: 350),
      () => unawaited(_searchLive(term)),
    );
  }

  List<DiscoveryTarget> _mergeUnique(
    List<DiscoveryTarget> existing,
    List<DiscoveryTarget> incoming,
  ) {
    final seen = {
      for (final target in existing)
        '${target is DiscoveryRestaurant ? "restaurant" : "product"}:${target.id}',
    };
    final merged = List<DiscoveryTarget>.of(existing);
    for (final target in incoming) {
      final key =
          '${target is DiscoveryRestaurant ? "restaurant" : "product"}:${target.id}';
      if (seen.add(key)) merged.add(target);
    }
    return merged;
  }

  Future<void> _retryLive() async {
    if (_requiresDestination && _destinationError) {
      setState(() {
        _liveLoading = true;
        _liveFailed = false;
      });
      await _prepareLive();
      return;
    }
    await _searchLive(_query.text, isRetry: true);
  }

  Future<void> _searchLive(
    String raw, {
    bool append = false,
    bool isRetry = false,
  }) async {
    final repository = widget.repository;
    if (repository == null || _ensuring) return;
    _debounce?.cancel();
    if (_requiresDestination && _destinationError) {
      if (mounted) {
        setState(() {
          _liveLoading = false;
          _liveLoadingMore = false;
          _liveFailed = true;
          _liveResults = null;
          _liveHasMore = false;
          _liveTotal = 0;
        });
      }
      return;
    }
    final term = _searchTerm(raw);
    final req = isRetry && _coordinator.activeQuery == term
        ? _coordinator.retry()
        : _coordinator.begin(term);
    if (req == null || req.query.isEmpty) {
      if (mounted) {
        setState(() {
          _liveLoading = false;
          _liveLoadingMore = false;
          _liveFailed = false;
          _liveLoadMoreFailed = false;
          _liveHasMore = false;
          _liveTotal = 0;
          _liveResults = null;
        });
      }
      return;
    }
    if (!mounted) return;
    final offset = append ? (_liveResults?.length ?? 0) : 0;
    setState(() {
      if (append) {
        _liveLoadingMore = true;
        _liveLoadMoreFailed = false;
      } else {
        _liveLoading = true;
        _liveLoadingMore = false;
        _liveFailed = false;
        _liveLoadMoreFailed = false;
        _liveHasMore = false;
        _liveTotal = 0;
        _liveResults = null;
      }
    });
    try {
      final destination = _broadenCoverage
          ? null
          : widget.session?.destination.value;
      final DiscoveryPage page;
      if (repository is PagedDiscoveryRepository) {
        page = await repository.searchPage(
          query: req.query,
          latitude: destination?.latitude,
          longitude: destination?.longitude,
          minPrice: _minPrice,
          maxPrice: _maxPrice,
          sort: _sort,
          limit: 20,
          offset: offset,
        );
      } else {
        final items = await repository.search(
          query: req.query,
          latitude: destination?.latitude,
          longitude: destination?.longitude,
        );
        page = DiscoveryPage(
          items: items,
          total: items.length,
          offset: 0,
          limit: 20,
          hasMore: false,
        );
      }
      if (!mounted ||
          !_coordinator.isCurrent(req.token, _searchTerm(_query.text))) {
        return;
      }
      setState(() {
        _liveLoading = false;
        _liveLoadingMore = false;
        _liveFailed = false;
        _liveLoadMoreFailed = false;
        _liveResults = append
            ? _mergeUnique(_liveResults ?? const [], page.items)
            : page.items;
        _liveTotal = page.total;
        _liveHasMore = page.hasMore;
      });
    } catch (_) {
      if (!mounted ||
          !_coordinator.isCurrent(req.token, _searchTerm(_query.text))) {
        return;
      }
      setState(() {
        if (append) {
          _liveLoadingMore = false;
          _liveLoadMoreFailed = true;
        } else {
          _liveLoading = false;
          _liveFailed = true;
          _liveResults = null;
          _liveHasMore = false;
          _liveTotal = 0;
        }
      });
    }
  }

  void _applyFilters({
    DiscoverySort? sort,
    bool? broadenCoverage,
    bool updatePrice = false,
    String? minPrice,
    String? maxPrice,
  }) {
    setState(() {
      if (sort != null) _sort = sort;
      if (broadenCoverage != null) {
        _broadenCoverage = broadenCoverage;
        if (broadenCoverage) _destinationError = false;
      }
      if (updatePrice) {
        _minPrice = minPrice;
        _maxPrice = maxPrice;
        _priceError = false;
      }
    });
    final term = _searchTerm(_query.text);
    if (term.isNotEmpty) {
      if (broadenCoverage == false && _requiresDestination) {
        unawaited(_prepareLive());
      } else {
        unawaited(_searchLive(term));
      }
    }
  }

  void _submitPriceFilters() {
    final minText = _minPriceController.text.trim();
    final maxText = _maxPriceController.text.trim();
    final min = minText.isEmpty ? null : minText;
    final max = maxText.isEmpty ? null : maxText;
    if (!isValidDiscoveryPriceRange(min, max)) {
      setState(() => _priceError = true);
      return;
    }
    _applyFilters(updatePrice: true, minPrice: min, maxPrice: max);
  }

  void _clearFilters() {
    _minPriceController.clear();
    _maxPriceController.clear();
    setState(() {
      _minPrice = null;
      _maxPrice = null;
      _sort = DiscoverySort.relevance;
      _broadenCoverage = false;
      _priceError = false;
    });
    final term = _searchTerm(_query.text);
    if (term.isNotEmpty) {
      unawaited(_searchLive(term));
    }
  }

  void _submit(String value) {
    final term = _isLive ? _searchTerm(value) : value.trim();
    if (_isLive ? term.isEmpty : _normalise(term).isEmpty) return;
    _debounce?.cancel();
    _focus.unfocus();
    if (!_isLive) {
      setState(() {
        _recent.removeWhere((item) => _normalise(item) == _normalise(term));
        _recent.insert(0, term);
        if (_recent.length > 5) _recent.removeLast();
      });
      return;
    }
    unawaited(_recordHistory(term));
    if (_requiresDestination && _destinationError) {
      unawaited(_retryLive());
    } else {
      unawaited(_searchLive(term));
    }
  }

  Future<void> _recordHistory(String term) async {
    final updated = await _historyStore.record(term);
    if (!mounted) return;
    setState(() => _recent = List<String>.of(updated));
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

  Future<void> _openRoute(String route) async {
    _focus.unfocus();
    final term = _searchTerm(_query.text);
    final results = _liveResults;
    SearchSnapshotKey? savedKey;
    if (term.isNotEmpty && results != null) {
      savedKey = _snapshotKey(term);
      final offset = _scrollController.hasClients
          ? _scrollController.offset
          : 0.0;
      _sessionStore.save(
        SearchSnapshot(key: savedKey, items: results, scrollOffset: offset),
      );
    }
    await Navigator.pushNamed(context, route);
    if (!mounted || savedKey == null) return;
    final restored = _sessionStore.read(savedKey);
    if (restored == null) return;
    setState(() {
      _liveResults = restored.items;
      _liveHasMore = restored.key.pagination.hasMore;
      _liveTotal =
          _parseTotal(restored.key.pagination.cursor) ?? restored.items.length;
      _liveLoading = false;
      _liveFailed = false;
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && _scrollController.hasClients) {
        final max = _scrollController.position.maxScrollExtent;
        _scrollController.jumpTo(restored.scrollOffset.clamp(0.0, max));
      }
    });
  }

  void _openTarget(DiscoveryTarget target) {
    final route = switch (target) {
      DiscoveryRestaurant(:final slug) => '/restaurants/$slug',
      DiscoveryProduct(:final restaurantId, :final id) =>
        '/products/$restaurantId/$id',
    };
    unawaited(_openRoute(route));
  }

  Future<void> _handleRequireSignIn() async {
    _focus.unfocus();
    final handler = widget.onRequireSignIn;
    if (handler == null) return;
    await handler(context);
    if (!mounted) return;
    if (widget.favorites?.authenticated == true) {
      unawaited(widget.favorites!.load());
    }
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
                                    key: const ValueKey('clear-search-history'),
                                    onPressed: () => unawaited(_clearHistory()),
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

  Widget _buildLiveControls(BuildContext context) {
    final p = BloomColors.of(context);
    final hasDestination = widget.session?.destination.value != null;
    final supportsPaged = widget.repository is PagedDiscoveryRepository;
    if (!supportsPaged && !hasDestination) return const SizedBox.shrink();
    return DecoratedBox(
      decoration: BoxDecoration(
        color: p.elevated,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: p.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 10,
          children: [
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (supportsPaged) ...[
                  ChoiceChip(
                    key: const ValueKey('sort-relevance'),
                    label: Text(bbCopy(context, 'الأكثر صلة', 'Relevance')),
                    selected: _sort == DiscoverySort.relevance,
                    onSelected: (_) =>
                        _applyFilters(sort: DiscoverySort.relevance),
                  ),
                  ChoiceChip(
                    key: const ValueKey('sort-price-asc'),
                    label: Text(
                      bbCopy(context, 'السعر: الأقل للأعلى', 'Price: Low–High'),
                    ),
                    selected: _sort == DiscoverySort.priceAsc,
                    onSelected: (_) =>
                        _applyFilters(sort: DiscoverySort.priceAsc),
                  ),
                  ChoiceChip(
                    key: const ValueKey('sort-price-desc'),
                    label: Text(
                      bbCopy(context, 'السعر: الأعلى للأقل', 'Price: High–Low'),
                    ),
                    selected: _sort == DiscoverySort.priceDesc,
                    onSelected: (_) =>
                        _applyFilters(sort: DiscoverySort.priceDesc),
                  ),
                ],
                FilterChip(
                  key: const ValueKey('coverage-toggle'),
                  label: Text(
                    _broadenCoverage
                        ? bbCopy(
                            context,
                            'عرض كل المناطق المنشورة',
                            'All published areas',
                          )
                        : hasDestination
                        ? bbCopy(
                            context,
                            'ضمن منطقة التوصيل المختارة',
                            'Selected delivery area',
                          )
                        : bbCopy(context, 'توسيع التغطية', 'Broaden coverage'),
                  ),
                  selected: _broadenCoverage,
                  onSelected: (value) => _applyFilters(broadenCoverage: value),
                ),
                if (widget.favorites != null && widget.onOpenFavorites != null)
                  ActionChip(
                    key: const ValueKey('open-favorites'),
                    avatar: const Icon(Icons.favorite_outline, size: 18),
                    label: Text(bbCopy(context, 'المفضلة', 'Favorites')),
                    onPressed: () => widget.onOpenFavorites!(context),
                  ),
              ],
            ),
            if (supportsPaged) ...[
              Row(
                spacing: 8,
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: TextField(
                      key: const ValueKey('filter-min-price'),
                      controller: _minPriceController,
                      keyboardType: const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      textDirection: TextDirection.ltr,
                      decoration: InputDecoration(
                        isDense: true,
                        labelText: bbCopy(context, 'أقل سعر', 'Min price'),
                        hintText: '0.00',
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      onChanged: (_) {
                        if (_priceError) setState(() => _priceError = false);
                      },
                    ),
                  ),
                  Expanded(
                    child: TextField(
                      key: const ValueKey('filter-max-price'),
                      controller: _maxPriceController,
                      keyboardType: const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      textDirection: TextDirection.ltr,
                      decoration: InputDecoration(
                        isDense: true,
                        labelText: bbCopy(context, 'أعلى سعر', 'Max price'),
                        hintText: '100.00',
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      onChanged: (_) {
                        if (_priceError) setState(() => _priceError = false);
                      },
                    ),
                  ),
                  TextButton(
                    key: const ValueKey('apply-price-filters'),
                    onPressed: _submitPriceFilters,
                    child: Text(bbCopy(context, 'تطبيق', 'Apply')),
                  ),
                  if (_hasActiveFilters)
                    TextButton(
                      key: const ValueKey('clear-discovery-filters'),
                      onPressed: _clearFilters,
                      child: Text(bbCopy(context, 'مسح', 'Clear')),
                    ),
                ],
              ),
              if (_priceError)
                Text(
                  bbCopy(
                    context,
                    'أدخل أسعارًا صالحة بحيث لا يزيد الحد الأدنى عن الحد الأعلى.',
                    'Enter valid prices with minimum not greater than maximum.',
                  ),
                  style: bbText(13, p.brandText, weight: 700, line: 18),
                ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildLive(BuildContext context, String raw, String browse) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final query = _searchTerm(raw);
    final searching = query.isNotEmpty;
    final results = _liveResults ?? const <DiscoveryTarget>[];
    final supportsPaged = widget.repository is PagedDiscoveryRepository;
    final state = describeSearchState(
      query: query,
      loading: _liveLoading,
      failed: _liveFailed,
      itemCount: results.length,
      english: en,
    );
    final countText = supportsPaged
        ? bbCopy(
            context,
            'نتائج من الكتالوج المنشور: ${results.length} من $_liveTotal',
            'Published catalog results: ${results.length} of $_liveTotal',
          )
        : bbCopy(
            context,
            'نتائج من الكتالوج المنشور: ${results.length}',
            'Published catalog results: ${results.length}',
          );
    return ListView(
      key: ValueKey('live-$searching'),
      controller: _scrollController,
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.fromLTRB(20, 10, 20, 44),
      children: [
        _buildLiveControls(context),
        const SizedBox(height: 16),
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
                key: const ValueKey('clear-search-history'),
                onPressed: () => unawaited(_clearHistory()),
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
          Text(state.message, style: bbText(14, p.secondary, line: 20)),
        ] else ...[
          Semantics(liveRegion: true, child: _Heading(state.title)),
          if (!_liveLoading && !_liveFailed) ...[
            const SizedBox(height: 6),
            Text(
              query.isEmpty ? '' : countText,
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
            _LiveError(
              message: _destinationError
                  ? bbCopy(
                      context,
                      'تعذّر التحقق من عنوان التوصيل. لن يتم توسيع البحث تلقائيًا. أعد المحاولة أو وسّع التغطية يدويًا.',
                      'Could not verify your delivery address. Search was not broadened. Retry or broaden coverage manually.',
                    )
                  : null,
              onRetry: () => unawaited(_retryLive()),
            )
          else if (results.isEmpty)
            _LiveNoMatches(
              query: query,
              browse: browse,
              onBrowse: () => _open(widget.onCategories),
            )
          else ...[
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
                          favorites: widget.favorites,
                          onRequireSignIn: _handleRequireSignIn,
                          catalogRepository: widget.catalogRepository,
                          liveCart: widget.liveCart,
                          cartEnabled: widget.cartEnabled,
                          onConfigure: (route) => unawaited(_openRoute(route)),
                        ),
                      ),
                  ],
                );
              },
            ),
            if (_liveHasMore) ...[
              const SizedBox(height: 16),
              if (_liveLoadMoreFailed)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text(
                    bbCopy(
                      context,
                      'تعذّر تحميل المزيد من النتائج.',
                      'Could not load more results.',
                    ),
                    textAlign: TextAlign.center,
                    style: bbText(13, p.brandText, weight: 700, line: 18),
                  ),
                ),
              Center(
                child: OutlinedButton(
                  key: const ValueKey('load-more-results'),
                  onPressed: _liveLoadingMore
                      ? null
                      : () => unawaited(_searchLive(_query.text, append: true)),
                  child: Text(
                    _liveLoadingMore
                        ? bbCopy(context, 'جارٍ تحميل المزيد…', 'Loading more…')
                        : bbCopy(
                            context,
                            'عرض المزيد (${results.length} من $_liveTotal)',
                            'Load more (${results.length} of $_liveTotal)',
                          ),
                  ),
                ),
              ),
            ],
          ],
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
  const _LiveResultCard({
    required this.target,
    required this.onAction,
    this.favorites,
    this.onRequireSignIn,
    this.catalogRepository,
    this.liveCart,
    this.cartEnabled = true,
    this.onConfigure,
  });
  final DiscoveryTarget target;
  final VoidCallback onAction;
  final FavoritesController? favorites;
  final VoidCallback? onRequireSignIn;
  final CatalogRepository? catalogRepository;
  final LiveCart? liveCart;
  final bool cartEnabled;
  final ValueChanged<String>? onConfigure;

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
    final showFavorite = favorites != null && onRequireSignIn != null;
    final showQuickAdd =
        product != null &&
        catalogRepository != null &&
        liveCart != null &&
        cartEnabled &&
        isDiscoveryProductEligible(target);
    final targetType = target is DiscoveryRestaurant ? 'restaurant' : 'product';

    final cardBody = BloomAction(
      key: key,
      label: label,
      onTap: onAction,
      radius: 20,
      color: p.elevated,
      border: showFavorite || showQuickAdd ? null : p.border,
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

    if (!showFavorite && !showQuickAdd) return cardBody;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: p.elevated,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: p.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          cardBody,
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (showFavorite)
                  FavoriteButton(
                    key: ValueKey('favorite-$targetType-${target.id}'),
                    controller: favorites!,
                    targetType: targetType,
                    targetId: target.id,
                    label: name,
                    onRequireSignIn: onRequireSignIn!,
                  ),
                if (showQuickAdd)
                  DiscoveryQuickAddButton(
                    key: ValueKey('quick-add-${target.id}'),
                    target: target,
                    repository: catalogRepository!,
                    cart: liveCart,
                    cartEnabled: cartEnabled,
                    onConfigure: onConfigure,
                  ),
              ],
            ),
          ),
        ],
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
  const _LiveError({required this.onRetry, this.message});
  final VoidCallback onRetry;
  final String? message;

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
              message ??
                  bbCopy(
                    context,
                    'البحث غير متاح حاليًا. تحقق من الاتصال وحاول مجددًا.',
                    'Search is unavailable right now. Check your connection and try again.',
                  ),
              textAlign: TextAlign.center,
              style: bbText(16, p.text, weight: 700, line: 23),
            ),
            BloomAction(
              key: const ValueKey('search-retry'),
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

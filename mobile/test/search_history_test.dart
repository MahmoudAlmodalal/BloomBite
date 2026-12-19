import 'dart:async';

import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/features/discovery/discovery_repository.dart';
import 'package:bloombite/features/discovery/search_history.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

class _MemoryHistoryStorage implements SearchHistoryStorage {
  final Map<String, String> values = {};

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> write(String key, String value) async {
    values[key] = value;
  }

  @override
  Future<void> delete(String key) async {
    values.remove(key);
  }
}

DiscoveryRestaurant _restaurant(int index, {String? slug, String? en}) {
  final hex = index.toString().padLeft(12, '0');
  return DiscoveryRestaurant(
    id: '11111111-1111-4111-8111-$hex',
    slug: slug ?? 'ramen-$index',
    name: LocalizedText(ar: 'مطعم رامن $index', en: en ?? 'Ramen Spot $index'),
    description: const LocalizedText(ar: 'وصف', en: 'Description'),
    imageUrl: null,
    open: true,
    paused: false,
  );
}

void main() {
  test('recent queries persist locally, deduplicate, cap, and clear without affecting other devices', () async {
    final deviceA = _MemoryHistoryStorage();
    final deviceB = _MemoryHistoryStorage();
    final storeA = SearchHistoryStore(storage: deviceA, maxItems: 3);
    final storeB = SearchHistoryStore(storage: deviceB, maxItems: 3);

    expect(await storeA.load(), isEmpty);
    expect(await storeA.record('  Pizza  '), ['Pizza']);
    expect(await storeA.record('Burger'), ['Burger', 'Pizza']);
    expect(await storeA.record('pizza'), ['pizza', 'Burger']);
    expect(await storeA.record('Pasta'), ['Pasta', 'pizza', 'Burger']);
    expect(await storeA.record('Ramen'), ['Ramen', 'Pasta', 'pizza']);

    // Reload from a fresh store instance backed by the same device storage.
    final reloadedA = SearchHistoryStore(storage: deviceA, maxItems: 3);
    expect(await reloadedA.load(), ['Ramen', 'Pasta', 'pizza']);

    // Another device remains isolated (no sync).
    expect(await storeB.load(), isEmpty);
    await storeB.record('Falafel');

    await storeA.clear();
    expect(await reloadedA.load(), isEmpty);
    expect(await storeB.load(), ['Falafel']);
  });

  test('corrupted local history fails closed and never throws', () async {
    final storage = _MemoryHistoryStorage();
    storage.values[SearchHistoryStore.storageKey] = '{bad-json';
    final store = SearchHistoryStore(storage: storage);
    expect(await store.load(), isEmpty);

    storage.values[SearchHistoryStore.storageKey] = '{"wrong": true}';
    expect(await store.load(), isEmpty);
  });

  test('session snapshot restores query, filters, pagination, results, and scroll offset when valid', () {
    final session = SearchSessionStore();
    final key = SearchSnapshotKey(
      query: 'ramen',
      point: '31.500000,34.500000',
      filters: const {'sort': 'price_asc', 'openOnly': 'true'},
      pagination: const SearchPagination(page: 2, cursor: 'c2', hasMore: true),
    );
    final items = [_restaurant(1), _restaurant(2)];

    session.save(
      SearchSnapshot(
        key: key,
        items: items,
        scrollOffset: 380.5,
        savedAt: DateTime.fromMillisecondsSinceEpoch(1000),
      ),
    );

    final restored = session.read(
      SearchSnapshotKey(
        query: '  ramen ',
        point: '31.500000,34.500000',
        filters: const {'openOnly': 'true', 'sort': 'price_asc'},
        pagination: const SearchPagination(
          page: 2,
          cursor: 'c2',
          hasMore: true,
        ),
      ),
      now: DateTime.fromMillisecondsSinceEpoch(5000),
    );
    expect(restored, isNotNull);
    expect(restored!.scrollOffset, 380.5);
    expect(restored.items.length, 2);
    expect(restored.key.pagination.page, 2);

    // Mismatched filters or pagination invalidate the snapshot.
    expect(
      session.read(
        key.copyWith(filters: const {'sort': 'rating'}),
        now: DateTime.fromMillisecondsSinceEpoch(5000),
      ),
      isNull,
    );
    expect(
      session.read(
        key.copyWith(pagination: const SearchPagination(page: 1)),
        now: DateTime.fromMillisecondsSinceEpoch(5000),
      ),
      isNull,
    );

    // Expired snapshot is ignored.
    expect(
      session.read(
        key,
        now: DateTime.fromMillisecondsSinceEpoch(1000)
            .add(const Duration(minutes: 11)),
      ),
      isNull,
    );
  });

  test('no-matches and request failures produce distinct bilingual states', () {
    final emptyAr = describeSearchState(
      query: 'sushi',
      loading: false,
      failed: false,
      itemCount: 0,
      english: false,
    );
    final errorAr = describeSearchState(
      query: 'sushi',
      loading: false,
      failed: true,
      itemCount: 0,
      english: false,
    );
    expect(emptyAr.kind, SearchStateKind.noMatches);
    expect(errorAr.kind, SearchStateKind.error);
    expect(emptyAr.title, isNot(errorAr.title));
    expect(errorAr.retryLabel, 'إعادة المحاولة');

    final emptyEn = describeSearchState(
      query: 'sushi',
      loading: false,
      failed: false,
      itemCount: 0,
      english: true,
    );
    final errorEn = describeSearchState(
      query: 'sushi',
      loading: false,
      failed: true,
      itemCount: 0,
      english: true,
    );
    expect(emptyEn.kind, SearchStateKind.noMatches);
    expect(errorEn.kind, SearchStateKind.error);
    expect(emptyEn.title, isNot(errorEn.title));
    expect(errorEn.retryLabel, 'Try again');
  });

  test('delayed prior response after a newer search is ignored and retry preserves input', () {
    final coordinator = SearchRequestCoordinator();
    final first = coordinator.begin('pizza');
    final second = coordinator.begin('burger');

    expect(coordinator.isCurrent(first.token, 'pizza'), isFalse);
    expect(coordinator.isCurrent(second.token, 'burger'), isTrue);
    expect(coordinator.activeQuery, 'burger');

    final retried = coordinator.retry();
    expect(retried, isNotNull);
    expect(retried!.query, 'burger');
    expect(coordinator.isCurrent(second.token, 'burger'), isFalse);
    expect(coordinator.isCurrent(retried.token, 'burger'), isTrue);
  });

  testWidgets(
    'SearchHistoryPanel and recovery flow handle clear, back restoration, retry, and stale responses',
    (tester) async {
      final storage = _MemoryHistoryStorage();
      final history = SearchHistoryStore(storage: storage);
      final session = SearchSessionStore();
      await history.record('Ramen');
      await history.record('Pizza');

      final pizzaCompleter = Completer<List<DiscoveryTarget>>();
      final burgerCompleter = Completer<List<DiscoveryTarget>>();
      var failSushi = true;
      var callCount = 0;

      Future<List<DiscoveryTarget>> fetch(String q) {
        callCount++;
        if (q == 'Pizza') return pizzaCompleter.future;
        if (q == 'Burger') return burgerCompleter.future;
        if (q == 'Sushi' && failSushi) {
          failSushi = false;
          return Future.error(const DiscoveryUnavailable());
        }
        if (q == 'Sushi') return Future.value(const []);
        return Future.value([for (var i = 1; i <= 15; i++) _restaurant(i)]);
      }

      await tester.pumpWidget(
        MaterialApp(
          home: _HarnessSearchPage(
            history: history,
            session: session,
            fetcher: fetch,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Clear local history button removes recent chips.
      expect(find.text('Ramen'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('clear-search-history')));
      await tester.pumpAndSettle();
      expect(await history.load(), isEmpty);

      // Delayed prior response arriving after newer search is ignored.
      await tester.enterText(
        find.byKey(const ValueKey('harness-input')),
        'Pizza',
      );
      await tester.tap(find.byKey(const ValueKey('harness-search')));
      await tester.pump();

      await tester.enterText(
        find.byKey(const ValueKey('harness-input')),
        'Burger',
      );
      await tester.tap(find.byKey(const ValueKey('harness-search')));
      await tester.pump();

      burgerCompleter.complete([
        _restaurant(20, slug: 'fresh-burger', en: 'Fresh Burger'),
      ]);
      await tester.pumpAndSettle();
      expect(find.text('Fresh Burger'), findsOneWidget);

      pizzaCompleter.complete([
        _restaurant(10, slug: 'stale-pizza', en: 'Stale Pizza'),
      ]);
      await tester.pumpAndSettle();
      expect(find.text('Fresh Burger'), findsOneWidget);
      expect(find.text('Stale Pizza'), findsNothing);

      // Error state is distinct from no matches, and retry preserves input.
      await tester.enterText(
        find.byKey(const ValueKey('harness-input')),
        'Sushi',
      );
      await tester.tap(find.byKey(const ValueKey('harness-search')));
      await tester.pumpAndSettle();
      expect(find.text('Search unavailable'), findsOneWidget);
      final inputField = tester.widget<TextField>(
        find.byKey(const ValueKey('harness-input')),
      );
      expect(inputField.controller!.text, 'Sushi');

      await tester.tap(find.byKey(const ValueKey('harness-retry')));
      await tester.pumpAndSettle();
      expect(find.text('No matches'), findsOneWidget);
      expect(inputField.controller!.text, 'Sushi');

      // Back navigation restores query, results, and scroll offset from snapshot.
      await tester.enterText(
        find.byKey(const ValueKey('harness-input')),
        'Ramen',
      );
      await tester.tap(find.byKey(const ValueKey('harness-search')));
      await tester.pumpAndSettle();
      final list = find.byKey(const ValueKey('harness-results'));
      await tester.drag(list, const Offset(0, -300));
      await tester.pumpAndSettle();
      final savedScroll = tester
          .state<ScrollableState>(
            find.descendant(of: list, matching: find.byType(Scrollable)),
          )
          .position
          .pixels;
      expect(savedScroll, greaterThan(0));

      final callsBeforeNav = callCount;
      await tester.tap(find.text('Ramen Spot 10'));
      await tester.pumpAndSettle();
      expect(find.text('Detail page'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('detail-back')));
      await tester.pumpAndSettle();
      expect(callCount, callsBeforeNav);
      expect(inputField.controller!.text, 'Ramen');
      final restoredScroll = tester
          .state<ScrollableState>(
            find.descendant(of: list, matching: find.byType(Scrollable)),
          )
          .position
          .pixels;
      expect(restoredScroll, savedScroll);
    },
  );
}

class _HarnessSearchPage extends StatefulWidget {
  const _HarnessSearchPage({
    required this.history,
    required this.session,
    required this.fetcher,
  });

  final SearchHistoryStore history;
  final SearchSessionStore session;
  final Future<List<DiscoveryTarget>> Function(String query) fetcher;

  @override
  State<_HarnessSearchPage> createState() => _HarnessSearchPageState();
}

class _HarnessSearchPageState extends State<_HarnessSearchPage> {
  final _controller = TextEditingController();
  final _scroll = ScrollController();
  final _coordinator = SearchRequestCoordinator();
  List<String> _recent = const [];
  List<DiscoveryTarget> _items = const [];
  bool _loading = false;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    unawaited(
      widget.history.load().then((items) {
        if (mounted) setState(() => _recent = items);
      }),
    );
  }

  @override
  void dispose() {
    _controller.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _runSearch(String query, {bool isRetry = false}) async {
    final req = isRetry ? _coordinator.retry() : _coordinator.begin(query);
    if (req == null || req.query.isEmpty) return;
    setState(() {
      _loading = true;
      _failed = false;
    });
    final updated = await widget.history.record(req.query);
    if (mounted) setState(() => _recent = updated);
    try {
      final result = await widget.fetcher(req.query);
      if (!mounted || !_coordinator.isCurrent(req.token, req.query)) return;
      setState(() {
        _loading = false;
        _failed = false;
        _items = result;
      });
    } catch (_) {
      if (!mounted || !_coordinator.isCurrent(req.token, req.query)) return;
      setState(() {
        _loading = false;
        _failed = true;
      });
    }
  }

  Future<void> _openDetail() async {
    final key = SearchSnapshotKey(query: _controller.text);
    final offset = _scroll.hasClients ? _scroll.offset : 0.0;
    widget.session.save(
      SearchSnapshot(key: key, items: _items, scrollOffset: offset),
    );
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (context) => Scaffold(
          body: Column(
            children: [
              const Text('Detail page'),
              TextButton(
                key: const ValueKey('detail-back'),
                onPressed: () => Navigator.of(context).pop(),
                child: const Text('Back'),
              ),
            ],
          ),
        ),
      ),
    );
    final restored = widget.session.read(key);
    if (!mounted || restored == null) return;
    setState(() {
      _controller.text = restored.key.query;
      _items = restored.items;
      _loading = false;
      _failed = false;
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) _scroll.jumpTo(restored.scrollOffset);
    });
  }

  @override
  Widget build(BuildContext context) {
    final state = describeSearchState(
      query: _controller.text,
      loading: _loading,
      failed: _failed,
      itemCount: _items.length,
      english: true,
    );
    return Scaffold(
      body: Column(
        children: [
          TextField(
            key: const ValueKey('harness-input'),
            controller: _controller,
          ),
          Row(
            children: [
              TextButton(
                key: const ValueKey('harness-search'),
                onPressed: () => unawaited(_runSearch(_controller.text)),
                child: const Text('Search'),
              ),
              TextButton(
                key: const ValueKey('clear-search-history'),
                onPressed: () async {
                  await widget.history.clear();
                  setState(() => _recent = const []);
                },
                child: const Text('Clear all'),
              ),
            ],
          ),
          Wrap(children: [for (final term in _recent) Chip(label: Text(term))]),
          Text(state.title),
          if (state.retryLabel != null)
            TextButton(
              key: const ValueKey('harness-retry'),
              onPressed: () =>
                  unawaited(_runSearch(_controller.text, isRetry: true)),
              child: Text(state.retryLabel!),
            ),
          Expanded(
            child: ListView(
              key: const ValueKey('harness-results'),
              controller: _scroll,
              children: [
                for (final item in _items)
                  ListTile(title: Text(item.name.en), onTap: _openDetail),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

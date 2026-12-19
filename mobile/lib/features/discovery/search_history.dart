import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'discovery_repository.dart';

const int searchQueryMaxLength = 80;

String normalizeSearchQuery(String value) {
  final collapsed = value.trim().replaceAll(RegExp(r'\s+'), ' ');
  if (collapsed.length <= searchQueryMaxLength) return collapsed;
  return collapsed.substring(0, searchQueryMaxLength).trim();
}

String _historyKey(String value) =>
    normalizeSearchQuery(value)
        .toLowerCase()
        .replaceAll(RegExp(r'[\u0640\u064B-\u065F\u0670]'), '')
        .replaceAll(RegExp('[إأآٱ]'), 'ا')
        .replaceAll('ى', 'ي');

abstract interface class SearchHistoryStorage {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class SecureSearchHistoryStorage implements SearchHistoryStorage {
  const SecureSearchHistoryStorage();

  static const _storage = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) =>
      _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

/// Device-local recent search history. Never syncs to a backend or other devices.
class SearchHistoryStore {
  SearchHistoryStore({
    this._storage = const SecureSearchHistoryStorage(),
    this.maxItems = 8,
  });

  static const storageKey = 'bloombite.search.history';

  final SearchHistoryStorage _storage;
  final int maxItems;

  int get _limit => maxItems.clamp(1, 25);

  Future<List<String>> load() async {
    try {
      final raw = await _storage.read(storageKey);
      if (raw == null || raw.isEmpty) return const [];
      final decoded = jsonDecode(raw);
      if (decoded is! List) return const [];
      final seen = <String>{};
      final items = <String>[];
      for (final entry in decoded) {
        if (entry is! String) continue;
        final cleaned = normalizeSearchQuery(entry);
        if (cleaned.isEmpty) continue;
        if (!seen.add(_historyKey(cleaned))) continue;
        items.add(cleaned);
        if (items.length >= _limit) break;
      }
      return List.unmodifiable(items);
    } catch (_) {
      return const [];
    }
  }

  Future<List<String>> record(String query) async {
    final cleaned = normalizeSearchQuery(query);
    final existing = await load();
    if (cleaned.isEmpty) return existing;
    final key = _historyKey(cleaned);
    final next = <String>[
      cleaned,
      for (final item in existing)
        if (_historyKey(item) != key) item,
    ].take(_limit).toList(growable: false);
    try {
      await _storage.write(storageKey, jsonEncode(next));
    } catch (_) {
      // Keep best-effort device-local persistence.
    }
    return List.unmodifiable(next);
  }

  Future<List<String>> remove(String query) async {
    final existing = await load();
    final key = _historyKey(query);
    final next = [
      for (final item in existing)
        if (_historyKey(item) != key) item,
    ];
    try {
      if (next.isEmpty) {
        await _storage.delete(storageKey);
      } else {
        await _storage.write(storageKey, jsonEncode(next));
      }
    } catch (_) {
      // Best-effort local deletion.
    }
    return List.unmodifiable(next);
  }

  Future<void> clear() async {
    try {
      await _storage.delete(storageKey);
    } catch (_) {
      // Best-effort local clear.
    }
  }
}

class SearchPagination {
  const SearchPagination({this.page = 1, this.cursor, this.hasMore = false});

  final int page;
  final String? cursor;
  final bool hasMore;

  Map<String, Object?> toCanonical() => {
    'page': page < 1 ? 1 : page,
    'cursor': (cursor == null || cursor!.isEmpty) ? null : cursor,
    'hasMore': hasMore,
  };
}

class SearchSnapshotKey {
  const SearchSnapshotKey({
    required this.query,
    this.point = '',
    this.filters = const {},
    this.pagination = const SearchPagination(),
  });

  final String query;
  final String point;
  final Map<String, String> filters;
  final SearchPagination pagination;

  SearchSnapshotKey copyWith({
    String? query,
    String? point,
    Map<String, String>? filters,
    SearchPagination? pagination,
  }) => SearchSnapshotKey(
    query: query ?? this.query,
    point: point ?? this.point,
    filters: filters ?? this.filters,
    pagination: pagination ?? this.pagination,
  );

  String signature() {
    final sortedKeys =
        filters.keys.where((k) => filters[k]!.isNotEmpty).toList()..sort();
    final canonicalFilters = {for (final key in sortedKeys) key: filters[key]};
    return jsonEncode({
      'query': normalizeSearchQuery(query),
      'point': point,
      'filters': canonicalFilters,
      'pagination': pagination.toCanonical(),
    });
  }
}

class SearchSnapshot {
  SearchSnapshot({
    required this.key,
    required List<DiscoveryTarget> items,
    required double scrollOffset,
    DateTime? savedAt,
  }) : items = List.unmodifiable(items),
       scrollOffset = scrollOffset.isFinite && scrollOffset > 0
           ? scrollOffset
           : 0.0,
       savedAt = savedAt ?? DateTime.now();

  final SearchSnapshotKey key;
  final List<DiscoveryTarget> items;
  final double scrollOffset;
  final DateTime savedAt;
}

/// Holds the active search snapshot in memory so returning from a result
/// restores query, filters, pagination, results, and scroll offset when valid.
class SearchSessionStore {
  SearchSessionStore({this.maxAge = const Duration(minutes: 10)});

  final Duration maxAge;
  SearchSnapshot? _snapshot;

  void save(SearchSnapshot snapshot) {
    if (normalizeSearchQuery(snapshot.key.query).isEmpty) {
      _snapshot = null;
      return;
    }
    _snapshot = snapshot;
  }

  SearchSnapshot? read(SearchSnapshotKey expected, {DateTime? now}) {
    final snapshot = _snapshot;
    if (snapshot == null) return null;
    final current = now ?? DateTime.now();
    if (current.isBefore(snapshot.savedAt) ||
        current.difference(snapshot.savedAt) > maxAge) {
      return null;
    }
    if (snapshot.key.signature() != expected.signature()) return null;
    return snapshot;
  }

  void clear() {
    _snapshot = null;
  }
}

enum SearchStateKind { idle, loading, error, noMatches, results }

class SearchStateDescriptor {
  const SearchStateDescriptor({
    required this.kind,
    required this.title,
    required this.message,
    this.retryLabel,
  });

  final SearchStateKind kind;
  final String title;
  final String message;
  final String? retryLabel;
}

SearchStateDescriptor describeSearchState({
  required String query,
  required bool loading,
  required bool failed,
  required int itemCount,
  required bool english,
}) {
  final normalized = normalizeSearchQuery(query);
  if (normalized.isEmpty) {
    return SearchStateDescriptor(
      kind: SearchStateKind.idle,
      title: english ? 'What are you craving?' : 'شو نفسك تاكل؟',
      message: english
          ? 'Search published restaurants and dishes in Arabic or English.'
          : 'ابحث في المطاعم والأطباق المنشورة بالعربي أو الإنجليزي.',
    );
  }
  if (loading) {
    return SearchStateDescriptor(
      kind: SearchStateKind.loading,
      title: english ? 'Searching…' : 'جارٍ البحث…',
      message: english
          ? 'Searching published menus…'
          : 'جارٍ البحث في القوائم المنشورة…',
    );
  }
  if (failed) {
    return SearchStateDescriptor(
      kind: SearchStateKind.error,
      title: english ? 'Search unavailable' : 'البحث غير متاح',
      message: english
          ? 'Search is unavailable right now. Your query is still here—try again.'
          : 'البحث غير متاح حاليًا. عبارة البحث ما زالت موجودة—حاول مجددًا.',
      retryLabel: english ? 'Try again' : 'إعادة المحاولة',
    );
  }
  if (itemCount == 0) {
    return SearchStateDescriptor(
      kind: SearchStateKind.noMatches,
      title: english ? 'No matches' : 'ما لقينا نتائج',
      message: english
          ? 'Try another dish or restaurant name in Arabic or English.'
          : 'جرّب اسم وجبة أو مطعم ثاني بالعربي أو الإنجليزي.',
    );
  }
  return SearchStateDescriptor(
    kind: SearchStateKind.results,
    title: english ? 'Search results' : 'نتائج البحث',
    message: english
        ? 'Published catalog results: $itemCount'
        : 'نتائج من الكتالوج المنشور: $itemCount',
  );
}

class ActiveSearchToken {
  const ActiveSearchToken({required this.token, required this.query});

  final int token;
  final String query;
}

/// Guards against delayed prior responses overwriting a newer search
/// and allows retry to repeat the active query without losing input.
class SearchRequestCoordinator {
  int _token = 0;
  String _activeQuery = '';

  String get activeQuery => _activeQuery;

  ActiveSearchToken begin(String rawQuery) {
    final query = normalizeSearchQuery(rawQuery);
    _activeQuery = query;
    return ActiveSearchToken(token: ++_token, query: query);
  }

  ActiveSearchToken? retry() {
    if (_activeQuery.isEmpty) return null;
    return begin(_activeQuery);
  }

  void cancel() {
    _token++;
  }

  bool isCurrent(int token, String rawQuery) =>
      token == _token && normalizeSearchQuery(rawQuery) == _activeQuery;
}

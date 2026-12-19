import 'dart:convert';

import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/features/delivery/destination.dart';
import 'package:bloombite/features/discovery/discovery_repository.dart';
import 'package:bloombite/features/discovery/search_screen.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

const _restaurantId = '11111111-1111-4111-8111-111111111111';
const _productAId = '22222222-2222-4222-8222-222222222222';
const _productBId = '33333333-3333-4333-8333-333333333333';
const _restaurantName = LocalizedText(ar: 'ألفا بيتزا', en: 'Alpha Pizza');
const _desc = LocalizedText(ar: 'وصف', en: 'Desc');

DiscoveryProduct _product(String id, String nameEn, String amount) =>
    DiscoveryProduct(
      id: id,
      restaurantId: _restaurantId,
      restaurantSlug: 'alpha-pizza',
      restaurantName: _restaurantName,
      name: LocalizedText(ar: nameEn, en: nameEn),
      description: _desc,
      imageUrl: null,
      price: Price(amount: amount, currency: 'ILS'),
      open: true,
      paused: false,
      inStock: true,
    );

http.Response _json(Object? body, {int status = 200}) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  status,
  headers: {'content-type': 'application/json; charset=utf-8'},
);

class _FakePagedDiscovery implements PagedDiscoveryRepository {
  _FakePagedDiscovery(this.handler);

  final Future<DiscoveryPage> Function(
    ({
      String query,
      String? latitude,
      String? longitude,
      String? minPrice,
      String? maxPrice,
      DiscoverySort sort,
      int limit,
      int offset,
    })
    call,
  )
  handler;

  final calls =
      <
        ({
          String query,
          String? latitude,
          String? longitude,
          String? minPrice,
          String? maxPrice,
          DiscoverySort sort,
          int limit,
          int offset,
        })
      >[];

  @override
  Future<List<DiscoveryTarget>> search({
    required String query,
    String? latitude,
    String? longitude,
    int limit = 20,
  }) async => (await searchPage(
    query: query,
    latitude: latitude,
    longitude: longitude,
    limit: limit,
  )).items;

  @override
  Future<DiscoveryPage> searchPage({
    required String query,
    String? latitude,
    String? longitude,
    String? minPrice,
    String? maxPrice,
    DiscoverySort sort = DiscoverySort.relevance,
    int limit = 20,
    int offset = 0,
  }) {
    final call = (
      query: query,
      latitude: latitude,
      longitude: longitude,
      minPrice: minPrice,
      maxPrice: maxPrice,
      sort: sort,
      limit: limit,
      offset: offset,
    );
    calls.add(call);
    return handler(call);
  }
}

DeliveryDestination _destination(String latitude, String longitude) =>
    DeliveryDestination.fromJson({
      'address': 'Home',
      'instructions': '',
      'latitude': latitude,
      'longitude': longitude,
      'id': 1,
      'revision': 2,
      'name': 'Home',
    });

Widget _app({
  required PagedDiscoveryRepository repository,
  CustomerSession? session,
  String initialQuery = 'Pizza',
}) => MaterialApp(
  home: Directionality(
    textDirection: TextDirection.ltr,
    child: SearchScreen(
      preview: false,
      initialQuery: initialQuery,
      repository: repository,
      session: session,
      onCategories: (_) => const SizedBox.shrink(),
      onProduct: (_) => const SizedBox.shrink(),
      onRestaurant: (_) => const SizedBox.shrink(),
      onQuickAdd: (_) {},
    ),
  ),
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  FlutterSecureStorage.setMockInitialValues({});

  test('searchPage forwards filters, sort, location and offset', () async {
    final requests = <http.Request>[];
    final repository = HttpDiscoveryRepository(
      origin: 'https://catalog.example',
      client: MockClient((request) async {
        requests.add(request);
        return _json({
          'items': [
            {
              'type': 'product',
              'id': _productAId,
              'restaurant': {
                'id': _restaurantId,
                'slug': 'alpha-pizza',
                'name': {'ar': 'ألفا', 'en': 'Alpha'},
              },
              'name': {'ar': 'بيتزا', 'en': 'Pizza'},
              'description': {'ar': 'وصف', 'en': 'Desc'},
              'price': {'amount': '30.00', 'currency': 'ILS'},
              'image_url': null,
              'availability': {'open': true, 'paused': false, 'in_stock': true},
            },
          ],
          'total': 3,
          'offset': 1,
          'limit': 1,
          'has_more': true,
        });
      }),
    );

    final page = await repository.searchPage(
      query: 'Pizza',
      latitude: '31.500000',
      longitude: '34.500000',
      minPrice: '20.00',
      maxPrice: '30.00',
      sort: DiscoverySort.priceAsc,
      limit: 1,
      offset: 1,
    );

    expect(requests.single.url.queryParameters, {
      'q': 'Pizza',
      'latitude': '31.500000',
      'longitude': '34.500000',
      'min_price': '20.00',
      'max_price': '30.00',
      'sort': 'price_asc',
      'limit': '1',
      'offset': '1',
    });
    expect(page.total, 3);
    expect(page.offset, 1);
    expect(page.limit, 1);
    expect(page.hasMore, isTrue);
    expect(page.items, hasLength(1));
  });

  test('searchPage rejects invalid price bounds and offsets locally', () async {
    var calls = 0;
    final repository = HttpDiscoveryRepository(
      origin: 'https://catalog.example',
      client: MockClient((_) async {
        calls++;
        return _json({'items': []});
      }),
    );

    await expectLater(
      repository.searchPage(query: 'Pizza', minPrice: '40', maxPrice: '30'),
      throwsFormatException,
    );
    await expectLater(
      repository.searchPage(query: 'Pizza', minPrice: '10.123'),
      throwsFormatException,
    );
    await expectLater(
      repository.searchPage(query: 'Pizza', offset: -1),
      throwsFormatException,
    );
    expect(calls, 0);
  });

  testWidgets('load more appends pages and sort change restarts pagination', (
    tester,
  ) async {
    final p1 = _product(_productAId, 'Pizza Equal 1', '30.00');
    final p2 = _product(_productBId, 'Pizza Equal 2', '30.00');
    final repository = _FakePagedDiscovery((call) async {
      if (call.sort == DiscoverySort.priceDesc) {
        return DiscoveryPage(
          items: [p2],
          total: 1,
          offset: 0,
          limit: 20,
          hasMore: false,
        );
      }
      if (call.offset == 0) {
        return DiscoveryPage(
          items: [p1],
          total: 2,
          offset: 0,
          limit: 20,
          hasMore: true,
        );
      }
      return DiscoveryPage(
        items: [p2],
        total: 2,
        offset: 1,
        limit: 20,
        hasMore: false,
      );
    });

    await tester.binding.setSurfaceSize(const Size(390, 1200));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_app(repository: repository));
    await tester.pumpAndSettle();

    expect(find.text('Pizza Equal 1'), findsOneWidget);
    expect(find.text('Pizza Equal 2'), findsNothing);
    expect(find.byKey(const ValueKey('load-more-results')), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('load-more-results')));
    await tester.pumpAndSettle();

    expect(find.text('Pizza Equal 1'), findsOneWidget);
    expect(find.text('Pizza Equal 2'), findsOneWidget);
    expect(repository.calls.last.offset, 1);

    await tester.tap(find.byKey(const ValueKey('sort-price-desc')));
    await tester.pumpAndSettle();

    expect(repository.calls.last.offset, 0);
    expect(repository.calls.last.sort, DiscoverySort.priceDesc);
    expect(find.text('Pizza Equal 1'), findsNothing);
    expect(find.text('Pizza Equal 2'), findsOneWidget);
  });

  testWidgets(
    'coverage toggle and price filter re-query and show empty state',
    (tester) async {
      final session = CustomerSession();
      session.destination.value = _destination('31.500000', '34.500000');
      final p1 = _product(_productAId, 'Pizza Covered', '30.00');
      final repository = _FakePagedDiscovery((call) async {
        if (call.minPrice == '100.00') {
          return const DiscoveryPage(
            items: [],
            total: 0,
            offset: 0,
            limit: 20,
            hasMore: false,
          );
        }
        return DiscoveryPage(
          items: [p1],
          total: 1,
          offset: 0,
          limit: 20,
          hasMore: false,
        );
      });

      await tester.binding.setSurfaceSize(const Size(390, 1200));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(_app(repository: repository, session: session));
      await tester.pumpAndSettle();

      expect(repository.calls.last.latitude, '31.500000');
      expect(repository.calls.last.longitude, '34.500000');

      await tester.tap(find.byKey(const ValueKey('coverage-toggle')));
      await tester.pumpAndSettle();

      expect(repository.calls.last.latitude, isNull);
      expect(repository.calls.last.longitude, isNull);

      await tester.enterText(
        find.byKey(const ValueKey('filter-min-price')),
        '100.00',
      );
      await tester.tap(find.byKey(const ValueKey('apply-price-filters')));
      await tester.pumpAndSettle();

      expect(repository.calls.last.minPrice, '100.00');
      expect(find.text('No matches'), findsOneWidget);
    },
  );
}

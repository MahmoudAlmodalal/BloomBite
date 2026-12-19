import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/features/discovery/discovery_repository.dart';
import 'package:bloombite/features/home/curated_picks.dart';
import 'package:bloombite/features/home/featured_repository.dart';
import 'package:bloombite/features/home/home_feed.dart';
import 'package:bloombite/features/home/home_screen.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

const _restaurantId = '11111111-1111-4111-8111-111111111111';
const _productId = '22222222-2222-4222-8222-222222222222';

final _restaurantJson = {
  'type': 'restaurant',
  'id': _restaurantId,
  'slug': 'olive-cafe',
  'name': {'ar': 'مقهى الزيتون', 'en': 'Olive Cafe'},
  'description': {'ar': 'مشروبات وحلويات', 'en': 'Drinks and desserts'},
  'image_url': null,
  'availability': {'open': true, 'paused': false},
};

final _productJson = {
  'type': 'product',
  'id': _productId,
  'restaurant': {
    'id': _restaurantId,
    'slug': 'olive-cafe',
    'name': {'ar': 'مقهى الزيتون', 'en': 'Olive Cafe'},
  },
  'name': {'ar': 'كنافة', 'en': 'Knafeh'},
  'description': {'ar': 'كنافة بالجبن', 'en': 'Cheese knafeh'},
  'price': {'amount': '18.50', 'currency': 'ILS'},
  'image_url': null,
  'availability': {'open': true, 'paused': false, 'in_stock': false},
};

class _FakeFeatured implements FeaturedRepository {
  _FakeFeatured(this.items, {this.fail = false});

  final List<DiscoveryTarget> items;
  final bool fail;

  @override
  Future<List<DiscoveryTarget>> featured({
    String? latitude,
    String? longitude,
    int limit = 20,
  }) async {
    if (fail) throw const DiscoveryUnavailable();
    return items;
  }
}

class _QueuedFeatured implements FeaturedRepository {
  _QueuedFeatured(this.handler);

  final Future<List<DiscoveryTarget>> Function(String? latitude) handler;

  @override
  Future<List<DiscoveryTarget>> featured({
    String? latitude,
    String? longitude,
    int limit = 20,
  }) => handler(latitude);
}

Widget _app(Widget home, {TextDirection dir = TextDirection.ltr}) {
  return MaterialApp(
    theme: ThemeData.light(),
    home: Directionality(
      textDirection: dir,
      child: Scaffold(body: home),
    ),
  );
}

void main() {
  setUpAll(() async {
    final loader = FontLoader('Almarai')
      ..addFont(rootBundle.load('assets/fonts/Almarai-Regular.ttf'))
      ..addFont(rootBundle.load('assets/fonts/Almarai-Bold.ttf'))
      ..addFont(rootBundle.load('assets/fonts/Almarai-ExtraBold.ttf'));
    await loader.load();
  });

  test(
    'HttpFeaturedRepository sends location and preserves target order',
    () async {
      Uri? seen;
      final client = MockClient((request) async {
        seen = request.url;
        return http.Response(
          jsonEncode({
            'items': [_productJson, _restaurantJson],
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final repo = HttpFeaturedRepository(
        origin: 'http://catalog.test',
        client: client,
      );
      final items = await repo.featured(
        latitude: '31.5012',
        longitude: '34.4668',
        limit: 10,
      );
      expect(seen?.path, '/api/v1/discovery/featured');
      expect(seen?.queryParameters, {
        'latitude': '31.5012',
        'longitude': '34.4668',
        'limit': '10',
      });
      expect(items.length, 2);
      expect(items[0], isA<DiscoveryProduct>());
      expect(items[0].id, _productId);
      expect(items[1], isA<DiscoveryRestaurant>());
      expect(items[1].id, _restaurantId);
    },
  );

  test(
    'HttpFeaturedRepository rejects duplicates and invalid coordinates',
    () async {
      final repo = HttpFeaturedRepository(
        origin: 'http://catalog.test',
        client: MockClient(
          (_) async => http.Response(
            jsonEncode({
              'items': [_productJson, _productJson],
            }),
            200,
            headers: {'content-type': 'application/json'},
          ),
        ),
      );
      await expectLater(repo.featured(), throwsA(isA<FormatException>()));
      await expectLater(
        repo.featured(latitude: '31.5'),
        throwsA(isA<FormatException>()),
      );
      await expectLater(
        repo.featured(latitude: '95.0', longitude: '34.0'),
        throwsA(isA<FormatException>()),
      );
    },
  );

  testWidgets('CuratedPicks omits empty sections without fixture fallback', (
    tester,
  ) async {
    await tester.pumpWidget(
      _app(CuratedPicks(repository: _FakeFeatured(const []))),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('curated-picks')), findsNothing);
    expect(find.text('Samboro Ramen'), findsNothing);
    expect(find.text('Most ordered'), findsNothing);
    await tester.pumpWidget(
      _app(CuratedPicks(repository: _FakeFeatured(const [], fail: true))),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('curated-picks')), findsNothing);
  });

  testWidgets(
    'CuratedPicks navigates to exact restaurant and product with live status',
    (tester) async {
      DiscoveryRestaurant? openedRestaurant;
      DiscoveryProduct? openedProduct;

      final restaurant = DiscoveryRestaurant(
        id: _restaurantId,
        slug: 'olive-cafe',
        name: const LocalizedText(ar: 'مقهى الزيتون', en: 'Olive Cafe'),
        description: const LocalizedText(ar: 'مشروبات', en: 'Drinks'),
        imageUrl: null,
        open: true,
        paused: false,
      );
      final product = DiscoveryProduct(
        id: _productId,
        restaurantId: _restaurantId,
        restaurantSlug: 'olive-cafe',
        restaurantName: const LocalizedText(
          ar: 'مقهى الزيتون',
          en: 'Olive Cafe',
        ),
        name: const LocalizedText(ar: 'كنافة', en: 'Knafeh'),
        description: const LocalizedText(
          ar: 'كنافة بالجبن',
          en: 'Cheese knafeh',
        ),
        imageUrl: null,
        price: const Price(amount: '18.50', currency: 'ILS'),
        open: true,
        paused: false,
        inStock: false,
      );

      await tester.pumpWidget(
        _app(
          SingleChildScrollView(
            child: CuratedPicks(
              repository: _FakeFeatured([restaurant, product]),
              onOpenRestaurant: (r) => openedRestaurant = r,
              onOpenProduct: (p) => openedProduct = p,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Curated picks'), findsOneWidget);
      expect(find.text('Selected by BloomBite editors'), findsOneWidget);
      expect(find.text('Sold out'), findsOneWidget);
      expect(find.text('Most ordered'), findsNothing);
      expect(find.textContaining('12,340'), findsNothing);

      await tester.tap(
        find.byKey(const ValueKey('curated-restaurant-$_restaurantId')),
      );
      expect(openedRestaurant?.slug, 'olive-cafe');
      expect(openedRestaurant?.id, _restaurantId);

      await tester.tap(
        find.byKey(const ValueKey('curated-product-$_productId')),
      );
      expect(openedProduct?.restaurantSlug, 'olive-cafe');
      expect(openedProduct?.id, _productId);
    },
  );

  testWidgets(
    'CuratedPicks preserves interleaved order across restaurants and dishes',
    (tester) async {
      const productTwoId = '33333333-3333-4333-8333-333333333333';
      final productOne = DiscoveryProduct(
        id: _productId,
        restaurantId: _restaurantId,
        restaurantSlug: 'olive-cafe',
        restaurantName: const LocalizedText(
          ar: 'مقهى الزيتون',
          en: 'Olive Cafe',
        ),
        name: const LocalizedText(ar: 'كنافة', en: 'Knafeh'),
        description: const LocalizedText(
          ar: 'كنافة بالجبن',
          en: 'Cheese knafeh',
        ),
        imageUrl: null,
        price: const Price(amount: '18.50', currency: 'ILS'),
        open: true,
        paused: false,
        inStock: true,
      );
      final restaurant = DiscoveryRestaurant(
        id: _restaurantId,
        slug: 'olive-cafe',
        name: const LocalizedText(ar: 'مقهى الزيتون', en: 'Olive Cafe'),
        description: const LocalizedText(ar: 'مشروبات', en: 'Drinks'),
        imageUrl: null,
        open: true,
        paused: false,
      );
      final productTwo = DiscoveryProduct(
        id: productTwoId,
        restaurantId: _restaurantId,
        restaurantSlug: 'olive-cafe',
        restaurantName: const LocalizedText(
          ar: 'مقهى الزيتون',
          en: 'Olive Cafe',
        ),
        name: const LocalizedText(ar: 'بقلاوة', en: 'Baklava'),
        description: const LocalizedText(
          ar: 'بقلاوة بالفستق',
          en: 'Pistachio baklava',
        ),
        imageUrl: null,
        price: const Price(amount: '22.00', currency: 'ILS'),
        open: true,
        paused: false,
        inStock: true,
      );

      await tester.pumpWidget(
        _app(
          SingleChildScrollView(
            child: CuratedPicks(
              repository: _FakeFeatured([productOne, restaurant, productTwo]),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final firstY = tester
          .getTopLeft(find.byKey(const ValueKey('curated-product-$_productId')))
          .dy;
      final secondY = tester
          .getTopLeft(
            find.byKey(const ValueKey('curated-restaurant-$_restaurantId')),
          )
          .dy;
      final thirdY = tester
          .getTopLeft(
            find.byKey(const ValueKey('curated-product-$productTwoId')),
          )
          .dy;
      expect(firstY, lessThan(secondY));
      expect(secondY, lessThan(thirdY));
    },
  );

  testWidgets(
    'CuratedPicks hides stale results during reload and discards superseded responses',
    (tester) async {
      const restAId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const restBId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const restCId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

      DiscoveryRestaurant restaurant(String id, String name) =>
          DiscoveryRestaurant(
            id: id,
            slug: name.toLowerCase(),
            name: LocalizedText(ar: name, en: name),
            description: const LocalizedText(ar: 'وصف', en: 'Desc'),
            imageUrl: null,
            open: true,
            paused: false,
          );

      final delayedB = Completer<List<DiscoveryTarget>>();
      final repo = _QueuedFeatured((lat) {
        if (lat == '31.1') return Future.value([restaurant(restAId, 'Alpha')]);
        if (lat == '31.2') return delayedB.future;
        return Future.value([restaurant(restCId, 'Gamma')]);
      });

      await tester.pumpWidget(
        _app(
          SingleChildScrollView(
            child: CuratedPicks(
              repository: repo,
              latitude: '31.1',
              longitude: '34.1',
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Alpha'), findsOneWidget);

      // Move to location B whose response is delayed. Stale A must disappear immediately.
      await tester.pumpWidget(
        _app(
          SingleChildScrollView(
            child: CuratedPicks(
              repository: repo,
              latitude: '31.2',
              longitude: '34.2',
            ),
          ),
        ),
      );
      expect(find.text('Alpha'), findsNothing);
      expect(find.byKey(const ValueKey('curated-picks')), findsNothing);

      // Move to location C before B resolves.
      await tester.pumpWidget(
        _app(
          SingleChildScrollView(
            child: CuratedPicks(
              repository: repo,
              latitude: '31.3',
              longitude: '34.3',
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Gamma'), findsOneWidget);

      // Now B resolves late; it must be discarded.
      delayedB.complete([restaurant(restBId, 'Beta')]);
      await tester.pumpAndSettle();
      expect(find.text('Beta'), findsNothing);
      expect(find.text('Gamma'), findsOneWidget);
    },
  );

  testWidgets(
    'HomeScreen in production hides demo recommendations and shows browse categories button',
    (tester) async {
      final restaurant = DiscoveryRestaurant(
        id: _restaurantId,
        slug: 'olive-cafe',
        name: const LocalizedText(ar: 'مقهى الزيتون', en: 'Olive Cafe'),
        description: const LocalizedText(ar: 'مشروبات', en: 'Drinks'),
        imageUrl: null,
        open: true,
        paused: false,
      );
      var tappedCategories = 0;

      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData.light(),
          home: Directionality(
            textDirection: TextDirection.ltr,
            child: HomeScreen(
              preview: false,
              featured: CuratedPicks(repository: _FakeFeatured([restaurant])),
              onCategories: () => tappedCategories++,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Curated picks'), findsOneWidget);
      expect(find.text('Most ordered'), findsNothing);
      expect(find.text('Featured pizza'), findsNothing);
      expect(find.text('Home kitchens'), findsNothing);
      expect(find.text('Restaurant previews'), findsNothing);
      expect(find.byType(HomeCategories), findsNothing);
      expect(find.byKey(const ValueKey('browse-categories')), findsOneWidget);
      expect(find.text('Browse categories'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('browse-categories')));
      expect(tappedCategories, 1);
    },
  );

  testWidgets(
    'HomeScreen in live Arabic shows Arabic browse categories button and no demo when only catalog is passed',
    (tester) async {
      var tappedCategories = 0;

      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData.light(),
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: HomeScreen(
              preview: false,
              catalog: const Text('Live catalog'),
              onCategories: () => tappedCategories++,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Live catalog'), findsOneWidget);
      expect(find.byType(HomeCategories), findsNothing);
      expect(find.text('Featured pizza'), findsNothing);
      expect(find.text('تصفّح التصنيفات'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('browse-categories')));
      expect(tappedCategories, 1);
    },
  );

  testWidgets(
    'HomeScreen keeps HomeCategories in offline demo mode when catalog and featured are null',
    (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData.light(),
          home: Directionality(
            textDirection: TextDirection.ltr,
            child: HomeScreen(preview: false, onCategories: () {}),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(HomeCategories), findsOneWidget);
      expect(find.byKey(const ValueKey('browse-categories')), findsNothing);
    },
  );
}

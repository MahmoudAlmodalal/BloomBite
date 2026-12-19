import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/features/catalog/catalog_screens.dart';
import 'package:bloombite/features/commerce/live_cart.dart';
import 'package:bloombite/features/delivery/destination.dart';
import 'package:bloombite/features/discovery/discovery_repository.dart';
import 'package:bloombite/features/discovery/search_history.dart';
import 'package:bloombite/features/discovery/search_screen.dart';
import 'package:bloombite/features/favorites/favorites_controller.dart';
import 'package:bloombite/features/favorites/live_favorites_screen.dart';
import 'package:bloombite/features/identity/customer_screen.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/main.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

const _restaurantAId = '11111111-1111-4111-8111-111111111111';
const _restaurantBId = '22222222-2222-4222-8222-222222222222';
const _dishId = '33333333-3333-4333-8333-333333333333';
const _sectionId = '44444444-4444-4444-8444-444444444444';
const _groupName = LocalizedText(ar: 'الإضافات', en: 'Extras');
const _choiceName = LocalizedText(ar: 'بيض', en: 'Egg');
const _description = LocalizedText(ar: 'وصف', en: 'Description');
const _ramenName = LocalizedText(ar: 'رامن', en: 'Ramen');
const _restaurantAName = LocalizedText(ar: 'سامبورو رامن', en: 'Samboro Ramen');
const _restaurantBName = LocalizedText(
  ar: 'سامبورو رامن هاوس',
  en: 'Samboro Ramen House',
);
const _chickenName = LocalizedText(ar: 'رامن الدجاج', en: 'Chicken Ramen');

const _restaurantTargetA = DiscoveryRestaurant(
  id: _restaurantAId,
  slug: 'samboro-ramen',
  name: _restaurantAName,
  description: _description,
  imageUrl: null,
  open: true,
  paused: false,
);
const _restaurantTargetB = DiscoveryRestaurant(
  id: _restaurantBId,
  slug: 'samboro-ramen-house',
  name: _restaurantBName,
  description: _description,
  imageUrl: null,
  open: false,
  paused: true,
);
const _productTarget = DiscoveryProduct(
  id: _dishId,
  restaurantId: _restaurantAId,
  restaurantSlug: 'samboro-ramen',
  restaurantName: _restaurantAName,
  name: _chickenName,
  description: _description,
  imageUrl: null,
  price: Price(amount: '49.00', currency: 'ILS'),
  open: true,
  paused: false,
  inStock: false,
);

const _restaurantA = Restaurant(
  id: _restaurantAId,
  slug: 'samboro-ramen',
  name: _restaurantAName,
  description: _description,
  coverUrl: null,
);
const _restaurantB = Restaurant(
  id: _restaurantBId,
  slug: 'samboro-ramen-house',
  name: _restaurantBName,
  description: _description,
  coverUrl: null,
);
const _dish = Dish(
  id: _dishId,
  name: _chickenName,
  description: _description,
  price: Price(amount: '49.00', currency: 'ILS'),
  imageUrl: null,
);
const _product = Product(
  dish: _dish,
  revision: '1',
  open: true,
  paused: false,
  inStock: true,
  groups: [
    ChoiceGroup('55555555-5555-4555-8555-555555555555', _groupName, 0, 1, [
      ProductChoice(
        '66666666-6666-4666-8666-666666666666',
        _choiceName,
        225,
        true,
      ),
    ]),
  ],
);

class _Catalog implements CatalogRepository {
  final menuSlugs = <String>[];
  final productReads = <(String, String)>[];

  @override
  Future<Price> calculate(
    String restaurantId,
    String itemId,
    int quantity,
    List<Map<String, String>> selections,
  ) async {
    final cents = 4900 * quantity;
    return Price(
      amount: '${cents ~/ 100}.${(cents % 100).toString().padLeft(2, '0')}',
      currency: 'ILS',
    );
  }

  @override
  Future<List<Restaurant>> listRestaurants() async => [
    _restaurantA,
    _restaurantB,
  ];

  @override
  Future<Menu> getMenu(String slug) async {
    menuSlugs.add(slug);
    final entry = slug == _restaurantB.slug ? _restaurantB : _restaurantA;
    return Menu(
      id: entry.id,
      slug: slug,
      name: entry.name,
      description: entry.description,
      coverUrl: null,
      sections: const [
        Section(id: _sectionId, name: _ramenName, items: [_dish]),
      ],
    );
  }

  @override
  Future<Product> getProduct(String restaurantId, String itemId) async {
    productReads.add((restaurantId, itemId));
    return _product;
  }
}

class _Discovery implements DiscoveryRepository {
  _Discovery(this.handler);

  final Future<List<DiscoveryTarget>> Function(int call) handler;
  final calls =
      <({String query, String? latitude, String? longitude, int limit})>[];

  @override
  Future<List<DiscoveryTarget>> search({
    required String query,
    String? latitude,
    String? longitude,
    int limit = 20,
  }) {
    calls.add((
      query: query,
      latitude: latitude,
      longitude: longitude,
      limit: limit,
    ));
    return handler(calls.length);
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

Future<void> _openSearch(
  WidgetTester tester, {
  required _Discovery discovery,
  required _Catalog catalog,
  bool english = true,
  CustomerSession? session,
}) async {
  await tester.binding.setSurfaceSize(const Size(390, 844));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(
    BloomBiteApp(
      english: english,
      repository: catalog,
      discoveryRepository: discovery,
      session: session,
    ),
  );
  await tester.pumpAndSettle();
  await tester.tap(
    find.text(
      english
          ? 'Search for a restaurant or dish...'
          : 'ابحث عن مطعم أو وجبة...',
    ),
  );
  await tester.pumpAndSettle();
  expect(find.byType(SearchScreen), findsOneWidget);
}

Future<void> _search(WidgetTester tester, String query) async {
  final field = find.byKey(const ValueKey('search-query'));
  await tester.enterText(field, query);
  await tester.testTextInput.receiveAction(TextInputAction.search);
  await tester.pumpAndSettle();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() async {
    final font = FontLoader('Almarai');
    for (final weight in ['Regular', 'Bold', 'ExtraBold']) {
      font.addFont(rootBundle.load('assets/fonts/Almarai-$weight.ttf'));
    }
    await font.load();
  });
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'live search labels similar targets and opens their exact destinations',
    (tester) async {
      final catalog = _Catalog();
      final discovery = _Discovery(
        (_) async => [_restaurantTargetA, _restaurantTargetB, _productTarget],
      );
      await _openSearch(
        tester,
        discovery: discovery,
        catalog: catalog,
        english: true,
      );

      await _search(tester, 'ramen');
      expect(discovery.calls.single.query, 'ramen');
      expect(discovery.calls.single.latitude, isNull);
      expect(discovery.calls.single.longitude, isNull);
      expect(discovery.calls.single.limit, 20);
      expect(find.text('Search results'), findsOneWidget);
      expect(find.text('Published catalog results: 3'), findsOneWidget);
      expect(find.bySemanticsLabel('View menu: Samboro Ramen'), findsOneWidget);
      expect(
        find.bySemanticsLabel(
          'View menu: Samboro Ramen House — Restaurant closed, Ordering paused',
        ),
        findsOneWidget,
      );
      expect(
        find.bySemanticsLabel('View dish: Chicken Ramen — Sold out'),
        findsOneWidget,
      );

      await tester.tap(
        find.byKey(const ValueKey('discovery-restaurant-$_restaurantBId')),
      );
      await tester.pumpAndSettle();
      expect(catalog.menuSlugs, ['samboro-ramen-house']);
      expect(find.byType(CatalogScreen), findsOneWidget);
      expect(find.text('Samboro Ramen House'), findsOneWidget);
      expect(find.text('Chicken Ramen'), findsOneWidget);

      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.byType(SearchScreen), findsOneWidget);
      expect(find.text('Search results'), findsOneWidget);

      await tester.tap(
        find.byKey(const ValueKey('discovery-product-$_dishId')),
      );
      await tester.pumpAndSettle();
      expect(catalog.productReads, [(_restaurantAId, _dishId)]);
      expect(find.byType(CatalogProductScreen), findsOneWidget);
      expect(find.text('Chicken Ramen'), findsOneWidget);
      expect(find.text('Egg'), findsOneWidget);
      expect(find.text('+2.25 ILS'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'live search uses the selected destination and repeats when it changes',
    (tester) async {
      final catalog = _Catalog();
      final discovery = _Discovery(
        (call) async => call == 1
            ? [_restaurantTargetA, _productTarget]
            : [_restaurantTargetB],
      );
      final session = CustomerSession();
      session.destination.value = _destination('31.500000', '34.500000');
      await _openSearch(
        tester,
        discovery: discovery,
        catalog: catalog,
        english: false,
        session: session,
      );

      await _search(tester, 'رامن');
      expect(discovery.calls, hasLength(1));
      expect(discovery.calls.single.query, 'رامن');
      expect(discovery.calls.single.latitude, '31.500000');
      expect(discovery.calls.single.longitude, '34.500000');
      expect(find.text('نتائج البحث'), findsOneWidget);
      expect(find.bySemanticsLabel('عرض قائمة سامبورو رامن'), findsOneWidget);
      expect(
        find.bySemanticsLabel('عرض طبق رامن الدجاج — نفد المخزون'),
        findsOneWidget,
      );

      session.destination.value = _destination('31.600000', '34.600000');
      await tester.pumpAndSettle();
      expect(discovery.calls, hasLength(2));
      expect(discovery.calls.last.query, 'رامن');
      expect(discovery.calls.last.latitude, '31.600000');
      expect(discovery.calls.last.longitude, '34.600000');
      expect(
        find.bySemanticsLabel(
          'عرض قائمة سامبورو رامن هاوس — المطعم مغلق، الطلبات متوقفة مؤقتًا',
        ),
        findsOneWidget,
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'live search shows failure and no matches without demo records, and retries',
    (tester) async {
      final catalog = _Catalog();
      final discovery = _Discovery((call) async {
        if (call == 1) throw const DiscoveryUnavailable();
        if (call == 2) return [_restaurantTargetA];
        return [];
      });
      await _openSearch(
        tester,
        discovery: discovery,
        catalog: catalog,
        english: true,
      );

      await _search(tester, 'ramen');
      expect(find.text('Search unavailable'), findsOneWidget);
      expect(find.text('Try again'), findsOneWidget);
      expect(find.text('No matches'), findsNothing);
      expect(find.text('Search results'), findsNothing);
      expect(find.textContaining('Published catalog results'), findsNothing);
      expect(find.text('Margherita Pizza'), findsNothing);
      expect(find.text('Classic Burger'), findsNothing);
      expect(find.text('Search covers the demo menu only'), findsNothing);

      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(discovery.calls, hasLength(2));
      expect(find.text('Search results'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('discovery-restaurant-$_restaurantAId')),
        findsOneWidget,
      );
      expect(find.text('Search unavailable'), findsNothing);

      await _search(tester, 'zzz');
      expect(discovery.calls, hasLength(3));
      expect(find.text('No matches'), findsOneWidget);
      expect(find.text('No results for “\u2068zzz\u2069”'), findsOneWidget);
      expect(find.text('Published catalog results: 0'), findsOneWidget);
      expect(find.bySemanticsLabel('Browse all categories'), findsOneWidget);
      expect(find.text('Margherita Pizza'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'integrated search clears local history and ignores delayed prior response',
    (tester) async {
      final storage = _MemoryHistoryStorage();
      final history = SearchHistoryStore(storage: storage);
      await history.record('Ramen');
      await history.record('Pizza');

      final pizzaCompleter = Completer<List<DiscoveryTarget>>();
      final burgerCompleter = Completer<List<DiscoveryTarget>>();
      final discovery = _Discovery((call) {
        if (call == 1) return pizzaCompleter.future;
        return burgerCompleter.future;
      });

      await tester.binding.setSurfaceSize(const Size(390, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('en'),
          supportedLocales: const [Locale('ar'), Locale('en')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: SearchScreen(
            preview: false,
            repository: discovery,
            historyStore: history,
            onCategories: (_) => const SizedBox.shrink(),
            onProduct: (_) => const SizedBox.shrink(),
            onRestaurant: (_) => const SizedBox.shrink(),
            onQuickAdd: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Ramen'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('clear-search-history')));
      await tester.pumpAndSettle();
      expect(await history.load(), isEmpty);
      expect(find.text('Ramen'), findsNothing);

      await tester.enterText(
        find.byKey(const ValueKey('search-query')),
        'Pizza',
      );
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pump();

      await tester.enterText(
        find.byKey(const ValueKey('search-query')),
        'Burger',
      );
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pump();

      const freshBurger = DiscoveryRestaurant(
        id: _restaurantAId,
        slug: 'fresh-burger',
        name: LocalizedText(ar: 'برجر طازج', en: 'Fresh Burger'),
        description: _description,
        imageUrl: null,
        open: true,
        paused: false,
      );
      const stalePizza = DiscoveryRestaurant(
        id: _restaurantBId,
        slug: 'stale-pizza',
        name: LocalizedText(ar: 'بيتزا قديمة', en: 'Stale Pizza'),
        description: _description,
        imageUrl: null,
        open: true,
        paused: false,
      );
      burgerCompleter.complete([freshBurger]);
      await tester.pumpAndSettle();
      expect(find.text('Fresh Burger'), findsOneWidget);

      pizzaCompleter.complete([stalePizza]);
      await tester.pumpAndSettle();
      expect(find.text('Fresh Burger'), findsOneWidget);
      expect(find.text('Stale Pizza'), findsNothing);
    },
  );

  testWidgets(
    'failed signed-in destination resolution never silently broadens search and retries destination first',
    (tester) async {
      var failAddresses = true;
      final session = CustomerSession(
        web: true,
        origin: 'http://127.0.0.1:8000',
        changes: const Stream<void>.empty(),
        client: MockClient((request) async {
          if (request.url.path == '/api/v1/auth/csrf') {
            return _jsonResponse({'csrfToken': 'tok'});
          }
          if (request.url.path == '/api/v1/auth/session') {
            return _jsonResponse(_customerSessionPayload());
          }
          if (request.url.path == '/api/v1/account/addresses') {
            if (failAddresses) {
              return _jsonResponse({'error': 'server_error'}, 500);
            }
            return _jsonResponse({
              'addresses': [
                {
                  'id': 1,
                  'revision': 1,
                  'name': 'Home',
                  'address': 'Gaza Center',
                  'instructions': '',
                  'latitude': '31.500000',
                  'longitude': '34.500000',
                  'is_default': true,
                },
              ],
            });
          }
          return _jsonResponse({}, 404);
        }),
      );
      await session.restore();
      expect(session.hasCustomerAccess, isTrue);
      expect(session.destination.value, isNull);

      final discovery = _Discovery((_) async => [_restaurantTargetA]);
      await tester.binding.setSurfaceSize(const Size(390, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('en'),
          supportedLocales: const [Locale('ar'), Locale('en')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: SearchScreen(
            preview: false,
            initialQuery: 'ramen',
            repository: discovery,
            session: session,
            onCategories: (_) => const SizedBox.shrink(),
            onProduct: (_) => const SizedBox.shrink(),
            onRestaurant: (_) => const SizedBox.shrink(),
            onQuickAdd: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Never silently broadened.
      expect(discovery.calls, isEmpty);
      expect(find.text('Search unavailable'), findsOneWidget);
      expect(find.textContaining('Search was not broadened'), findsOneWidget);

      failAddresses = false;
      await tester.tap(find.byKey(const ValueKey('search-retry')));
      await tester.pumpAndSettle();

      expect(discovery.calls, hasLength(1));
      expect(discovery.calls.single.latitude, '31.500000');
      expect(discovery.calls.single.longitude, '34.500000');
      expect(find.text('Samboro Ramen'), findsOneWidget);
    },
  );

  testWidgets(
    'integrated SearchScreen mounts FavoriteButton and DiscoveryQuickAddButton and respects eligibility',
    (tester) async {
      final rows = <Map<String, dynamic>>[];
      final session = CustomerSession(
        web: true,
        origin: 'http://127.0.0.1:8000',
        changes: const Stream<void>.empty(),
        client: MockClient((request) async {
          if (request.url.path == '/api/v1/auth/csrf') {
            return _jsonResponse({'csrfToken': 'tok'});
          }
          if (request.url.path == '/api/v1/auth/session') {
            return _jsonResponse(_customerSessionPayload());
          }
          if (request.url.path == '/api/v1/account/favorites') {
            if (request.method == 'POST') {
              final body = jsonDecode(request.body) as Map<String, dynamic>;
              if (body['action'] == 'save') {
                rows.add({
                  'target_type': 'product',
                  'target_id': _dishId,
                  'available': true,
                  'target': {
                    'type': 'product',
                    'id': _dishId,
                    'restaurant': {
                      'id': _restaurantAId,
                      'slug': 'samboro-ramen',
                      'name': {'ar': 'سامبورو رامن', 'en': 'Samboro Ramen'},
                    },
                    'name': {'ar': 'رامن الدجاج', 'en': 'Chicken Ramen'},
                    'description': {'ar': 'وصف', 'en': 'Description'},
                    'price': {'amount': '49.00', 'currency': 'ILS'},
                    'image_url': null,
                    'availability': {
                      'open': true,
                      'paused': false,
                      'in_stock': true,
                    },
                  },
                  'created_at': '2026-12-19T12:00:00Z',
                });
              }
            }
            return _jsonResponse({'favorites': rows});
          }
          if (request.url.path == '/api/v1/account/cart') {
            if (request.method == 'GET') {
              return _jsonResponse({'revision': 0, 'lines': []});
            }
            return _jsonResponse({
              'revision': 1,
              'lines': [
                {
                  'restaurant_id': _restaurantAId,
                  'restaurant_slug': 'samboro-ramen',
                  'item_id': _dishId,
                  'quantity': 1,
                  'selections': [],
                  'choice_names': [],
                  'name': {'ar': 'رامن الدجاج', 'en': 'Chicken Ramen'},
                  'currency': 'ILS',
                  'amount': '49.00',
                },
              ],
            });
          }
          return _jsonResponse({}, 404);
        }),
      );
      await session.restore();
      session.destination.value = _destination('31.500000', '34.500000');

      const eligibleProduct = DiscoveryProduct(
        id: _dishId,
        restaurantId: _restaurantAId,
        restaurantSlug: 'samboro-ramen',
        restaurantName: _restaurantAName,
        name: _chickenName,
        description: _description,
        imageUrl: null,
        price: Price(amount: '49.00', currency: 'ILS'),
        open: true,
        paused: false,
        inStock: true,
      );
      final catalog = _Catalog();
      final cart = LiveCart(catalog, session: session);
      await cart.loadServer();
      final favorites = FavoritesController(session: session);
      final discovery = _Discovery(
        (_) async => [eligibleProduct, _restaurantTargetB],
      );

      await tester.binding.setSurfaceSize(const Size(390, 950));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('en'),
          supportedLocales: const [Locale('ar'), Locale('en')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: SearchScreen(
            preview: false,
            initialQuery: 'ramen',
            repository: discovery,
            session: session,
            favorites: favorites,
            catalogRepository: catalog,
            liveCart: cart,
            onRequireSignIn: (_) async {},
            onOpenFavorites: (ctx) => Navigator.of(ctx).push(
              MaterialPageRoute<void>(
                builder: (_) => LiveFavoritesScreen(controller: favorites),
              ),
            ),
            onCategories: (_) => const SizedBox.shrink(),
            onProduct: (_) => const SizedBox.shrink(),
            onRestaurant: (_) => const SizedBox.shrink(),
            onQuickAdd: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // FavoriteButton mounted on both results.
      expect(
        find.byKey(const ValueKey('favorite-product-$_dishId')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('favorite-restaurant-$_restaurantBId')),
        findsOneWidget,
      );
      // DiscoveryQuickAddButton mounted only for eligible product.
      expect(find.byKey(const ValueKey('quick-add-$_dishId')), findsOneWidget);

      await tester.tap(
        find.descendant(
          of: find.byKey(const ValueKey('favorite-product-$_dishId')),
          matching: find.text('Save'),
        ),
      );
      await tester.pumpAndSettle();
      expect(favorites.isSaved('product', _dishId), isTrue);

      await tester.tap(find.byKey(const ValueKey('quick-add-$_dishId')));
      await tester.pumpAndSettle();
      expect(cart.count, 1);
      expect(find.text('Added · Qty 1 · 49.00 ILS'), findsOneWidget);

      // Open LiveFavoritesScreen from SearchScreen controls.
      await tester.tap(find.byKey(const ValueKey('open-favorites')));
      await tester.pumpAndSettle();
      expect(find.byType(LiveFavoritesScreen), findsOneWidget);
      expect(find.text('Chicken Ramen'), findsOneWidget);
    },
  );

  testWidgets('CustomerScreen provides favorites access', (tester) async {
    final session = CustomerSession(
      web: true,
      origin: 'http://127.0.0.1:8000',
      changes: const Stream<void>.empty(),
      client: MockClient((request) async {
        if (request.url.path == '/api/v1/auth/session') {
          return _jsonResponse(_customerSessionPayload());
        }
        if (request.url.path == '/api/v1/account/favorites') {
          return _jsonResponse({'favorites': []});
        }
        return _jsonResponse({}, 404);
      }),
    );
    await session.restore();
    final favorites = FavoritesController(session: session);

    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('en'),
        supportedLocales: const [Locale('ar'), Locale('en')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        home: CustomerScreen(
          session: session,
          favoritesPage: (_) => LiveFavoritesScreen(controller: favorites),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Favorites'));
    await tester.pumpAndSettle();
    expect(find.byType(LiveFavoritesScreen), findsOneWidget);
  });

  testWidgets(
    'SearchScreen restores scroll on back navigation without refetching',
    (tester) async {
      final many = [
        for (var i = 1; i <= 15; i++)
          DiscoveryRestaurant(
            id: '11111111-1111-4111-8111-${i.toString().padLeft(12, '0')}',
            slug: 'spot-$i',
            name: LocalizedText(ar: 'مطعم $i', en: 'Spot $i'),
            description: _description,
            imageUrl: null,
            open: true,
            paused: false,
          ),
      ];
      final discovery = _Discovery((_) async => many);
      final sessionStore = SearchSessionStore();
      await tester.binding.setSurfaceSize(const Size(390, 700));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('en'),
          supportedLocales: const [Locale('ar'), Locale('en')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          onGenerateRoute: (settings) {
            if (settings.name?.startsWith('/restaurants/') == true) {
              return MaterialPageRoute<void>(
                builder: (ctx) => Scaffold(
                  body: TextButton(
                    key: const ValueKey('detail-back'),
                    onPressed: () => Navigator.of(ctx).pop(),
                    child: const Text('Back'),
                  ),
                ),
              );
            }
            return null;
          },
          home: SearchScreen(
            preview: false,
            initialQuery: 'spot',
            repository: discovery,
            sessionStore: sessionStore,
            onCategories: (_) => const SizedBox.shrink(),
            onProduct: (_) => const SizedBox.shrink(),
            onRestaurant: (_) => const SizedBox.shrink(),
            onQuickAdd: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      final list = find.byType(ListView);
      final scrollable = tester.state<ScrollableState>(
        find.descendant(of: list, matching: find.byType(Scrollable)),
      );
      scrollable.position.jumpTo(350);
      await tester.pumpAndSettle();
      final savedScroll = scrollable.position.pixels;
      expect(savedScroll, greaterThan(0));
      final callsBefore = discovery.calls.length;

      await tester.tap(find.text('Spot 4'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('detail-back')));
      await tester.pumpAndSettle();

      expect(discovery.calls.length, callsBefore);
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

http.Response _jsonResponse(Object body, [int status = 200]) => http.Response(
  jsonEncode(body),
  status,
  headers: {'content-type': 'application/json; charset=utf-8'},
);

Map<String, dynamic> _customerSessionPayload() => {
  'id': 1,
  'email': 'nadia@example.test',
  'name': 'Nadia',
  'phone': '',
  'has_photo': false,
  'language': 'en',
  'theme': 'light',
  'grant_id': 10,
  'grants': [
    {'id': 10, 'role': 'customer'},
  ],
};

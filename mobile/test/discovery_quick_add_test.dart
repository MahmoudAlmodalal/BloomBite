import 'dart:convert';

import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/features/commerce/live_cart.dart';
import 'package:bloombite/features/discovery/discovery_quick_add.dart';
import 'package:bloombite/features/discovery/discovery_repository.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

const _restA = '11111111-1111-4111-8111-111111111111';
const _restB = '22222222-2222-4222-8222-222222222222';
const _dish1 = '33333333-3333-4333-8333-333333333333';
const _dish2 = '44444444-4444-4444-8444-444444444444';
const _group1 = '55555555-5555-4555-8555-555555555555';
const _choice1 = '66666666-6666-4666-8666-666666666666';

DiscoveryProduct _discoveryProduct({
  String id = _dish1,
  String restaurantId = _restA,
  String restaurantSlug = 'samboro-ramen',
  String amount = '49.00',
  String currency = 'ILS',
  bool open = true,
  bool paused = false,
  bool inStock = true,
  bool requiresChoices = false,
}) => DiscoveryProduct(
  id: id,
  restaurantId: restaurantId,
  restaurantSlug: restaurantSlug,
  restaurantName: const LocalizedText(ar: 'سامبورو رامن', en: 'Samboro Ramen'),
  name: const LocalizedText(ar: 'رامن ميسو', en: 'Miso Ramen'),
  description: const LocalizedText(ar: 'مرق غني', en: 'Rich broth'),
  imageUrl: null,
  price: Price(amount: amount, currency: currency),
  open: open,
  paused: paused,
  inStock: inStock,
  requiresChoices: requiresChoices,
);

const _discoveryRestaurant = DiscoveryRestaurant(
  id: _restA,
  slug: 'samboro-ramen',
  name: LocalizedText(ar: 'سامبورو رامن', en: 'Samboro Ramen'),
  description: LocalizedText(ar: 'رامن', en: 'Ramen'),
  imageUrl: null,
  open: true,
  paused: false,
);

Product _productDetail({
  String id = _dish1,
  String amount = '49.00',
  String currency = 'ILS',
  bool open = true,
  bool paused = false,
  bool inStock = true,
  String revision = 'rev-1',
  List<ChoiceGroup> groups = const [],
}) => Product(
  dish: Dish(
    id: id,
    name: const LocalizedText(ar: 'رامن ميسو', en: 'Miso Ramen'),
    description: const LocalizedText(ar: 'مرق غني', en: 'Rich broth'),
    price: Price(amount: amount, currency: currency),
    imageUrl: null,
  ),
  revision: revision,
  open: open,
  paused: paused,
  inStock: inStock,
  groups: groups,
);

class _FakeCatalogRepository implements CatalogRepository {
  _FakeCatalogRepository({required this.onGetProduct, this.onCalculate});

  final Future<Product> Function(String restaurantId, String itemId)
  onGetProduct;
  final Future<Price> Function(
    String restaurantId,
    String itemId,
    int quantity,
    List<Map<String, String>> selections,
  )?
  onCalculate;

  int productCalls = 0;
  int calculateCalls = 0;

  @override
  Future<Product> getProduct(String restaurantId, String itemId) {
    productCalls++;
    return onGetProduct(restaurantId, itemId);
  }

  @override
  Future<Price> calculate(
    String restaurantId,
    String itemId,
    int quantity,
    List<Map<String, String>> selections,
  ) {
    calculateCalls++;
    final cb = onCalculate;
    if (cb != null) {
      return cb(restaurantId, itemId, quantity, selections);
    }
    final cents = 4900 * quantity;
    return Future.value(
      Price(
        amount: '${cents ~/ 100}.${(cents % 100).toString().padLeft(2, '0')}',
        currency: 'ILS',
      ),
    );
  }

  @override
  Future<List<Restaurant>> listRestaurants() => throw UnimplementedError();

  @override
  Future<Menu> getMenu(String slug) => throw UnimplementedError();
}

Future<CustomerSession> _signedInSession({
  required Future<http.Response> Function(http.Request request) handler,
}) async {
  final client = MockClient((request) async {
    if (request.url.path == '/api/v1/auth/csrf') {
      return http.Response(
        jsonEncode({'csrfToken': 'test-csrf'}),
        200,
        headers: {'content-type': 'application/json; charset=utf-8'},
      );
    }
    if (request.url.path == '/api/v1/auth/login') {
      return http.Response(
        jsonEncode({
          'id': 7,
          'email': 'customer@example.test',
          'name': 'Customer',
          'phone': '+970599000000',
          'has_photo': false,
          'language': 'en',
          'theme': 'light',
          'grant_id': 1,
          'grants': [
            {'id': 1, 'role': 'customer'},
          ],
        }),
        200,
        headers: {'content-type': 'application/json; charset=utf-8'},
      );
    }
    return handler(request);
  });
  final session = CustomerSession(
    web: true,
    origin: 'http://127.0.0.1:8000',
    changes: const Stream<void>.empty(),
    client: client,
  );
  await session.login('customer@example.test', 'secret');
  return session;
}

Widget _wrap(Widget child, {Locale locale = const Locale('en')}) {
  return MaterialApp(
    locale: locale,
    supportedLocales: const [Locale('ar'), Locale('en')],
    localizationsDelegates: GlobalMaterialLocalizations.delegates,
    home: Scaffold(body: Center(child: child)),
  );
}

void main() {
  test(
    'eligibility hides quick-add for restaurants and unavailable dishes',
    () {
      expect(isDiscoveryProductEligible(_discoveryProduct()), isTrue);
      expect(isDiscoveryProductEligible(_discoveryRestaurant), isFalse);
      expect(
        isDiscoveryProductEligible(_discoveryProduct(open: false)),
        isFalse,
      );
      expect(
        isDiscoveryProductEligible(_discoveryProduct(paused: true)),
        isFalse,
      );
      expect(
        isDiscoveryProductEligible(_discoveryProduct(inStock: false)),
        isFalse,
      );
      expect(
        isDiscoveryProductEligible(_discoveryProduct(requiresChoices: true)),
        isFalse,
      );
    },
  );

  test('disabled cart rejects without calling repository', () async {
    final repo = _FakeCatalogRepository(
      onGetProduct: (_, _) async => _productDetail(),
    );
    final result = await performDiscoveryQuickAdd(
      target: _discoveryProduct(),
      repository: repo,
      cart: null,
    );
    expect(result.outcome, QuickAddOutcome.disabled);
    expect(repo.productCalls, 0);
  });

  test(
    'simple dish updates guest cart with server-confirmed quantity and price',
    () async {
      final repo = _FakeCatalogRepository(
        onGetProduct: (_, _) async => _productDetail(),
      );
      final cart = LiveCart(repo);
      final result = await performDiscoveryQuickAdd(
        target: _discoveryProduct(),
        repository: repo,
        cart: cart,
      );
      expect(result.outcome, QuickAddOutcome.added);
      expect(result.quantity, 1);
      expect(result.price?.amount, '49.00');
      expect(result.price?.currency, 'ILS');
      expect(cart.count, 1);
    },
  );

  test('simple dish updates signed-in cart using server snapshot', () async {
    final repo = _FakeCatalogRepository(
      onGetProduct: (_, _) async => _productDetail(),
    );
    final session = await _signedInSession(
      handler: (request) async {
        if (request.url.path == '/api/v1/account/cart' &&
            request.method == 'GET') {
          return http.Response(
            jsonEncode({'revision': 0, 'lines': []}),
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        if (request.url.path == '/api/v1/account/cart' &&
            request.method == 'POST') {
          return http.Response(
            jsonEncode({
              'revision': 1,
              'lines': [
                {
                  'restaurant_id': _restA,
                  'restaurant_slug': 'samboro-ramen',
                  'item_id': _dish1,
                  'quantity': 1,
                  'selections': [],
                  'choice_names': [],
                  'name': {'ar': 'رامن ميسو', 'en': 'Miso Ramen'},
                  'currency': 'ILS',
                  'amount': '49.00',
                },
              ],
            }),
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response('{}', 404);
      },
    );
    final cart = LiveCart(repo, session: session);
    await cart.loadServer();

    final result = await performDiscoveryQuickAdd(
      target: _discoveryProduct(),
      repository: repo,
      cart: cart,
    );
    expect(result.outcome, QuickAddOutcome.added);
    expect(result.quantity, 1);
    expect(result.price?.amount, '49.00');
    expect(cart.revision, 1);
    expect(cart.count, 1);
  });

  test(
    'dish requiring choices returns configuration route without mutating cart',
    () async {
      final repo = _FakeCatalogRepository(
        onGetProduct: (_, _) async => _productDetail(
          groups: const [
            ChoiceGroup(_group1, LocalizedText(ar: 'الحجم', en: 'Size'), 1, 1, [
              ProductChoice(
                _choice1,
                LocalizedText(ar: 'عادي', en: 'Regular'),
                0,
                true,
              ),
            ]),
          ],
        ),
      );
      final cart = LiveCart(repo);
      final result = await performDiscoveryQuickAdd(
        target: _discoveryProduct(),
        repository: repo,
        cart: cart,
      );
      expect(result.outcome, QuickAddOutcome.configure);
      expect(result.route, '/products/$_restA/$_dish1');
      expect(cart.count, 0);
    },
  );

  test(
    'conflicting restaurant rejects without replacing existing cart',
    () async {
      final repo = _FakeCatalogRepository(
        onGetProduct: (restaurantId, itemId) async => _productDetail(
          id: itemId,
          amount: restaurantId == _restB ? '18.00' : '49.00',
        ),
        onCalculate: (restaurantId, _, qty, _) async => Price(
          amount: restaurantId == _restB ? '18.00' : '49.00',
          currency: 'ILS',
        ),
      );
      final cart = LiveCart(repo);
      await cart.add(
        _restB,
        _productDetail(id: _dish2, amount: '18.00'),
        const {},
        1,
      );

      final result = await performDiscoveryQuickAdd(
        target: _discoveryProduct(),
        repository: repo,
        cart: cart,
      );
      expect(result.outcome, QuickAddOutcome.conflict);
      expect(result.currentRestaurantId, _restB);
      expect(cart.count, 1);
      expect(cart.lines.first.restaurantId, _restB);
    },
  );

  test('availability changing between display and add rejects without mutating cart', () async {
    final repo = _FakeCatalogRepository(
      onGetProduct: (_, _) async => _productDetail(inStock: false),
    );
    final cart = LiveCart(repo);
    final result = await performDiscoveryQuickAdd(
      target: _discoveryProduct(inStock: true),
      repository: repo,
      cart: cart,
    );
    expect(result.outcome, QuickAddOutcome.unavailable);
    expect(cart.count, 0);
  });

  test('stale server cart returns stale without claiming success', () async {
    final repo = _FakeCatalogRepository(
      onGetProduct: (_, _) async => _productDetail(),
    );
    final session = await _signedInSession(
      handler: (request) async {
        if (request.url.path == '/api/v1/account/cart' &&
            request.method == 'GET') {
          return http.Response(
            jsonEncode({'revision': 0, 'lines': []}),
            200,
            headers: {'content-type': 'application/json'},
          );
        }
        return http.Response(
          jsonEncode({'error': 'stale_cart'}),
          409,
          headers: {'content-type': 'application/json'},
        );
      },
    );
    final cart = LiveCart(repo, session: session);
    await cart.loadServer();

    final result = await performDiscoveryQuickAdd(
      target: _discoveryProduct(),
      repository: repo,
      cart: cart,
    );
    expect(result.outcome, QuickAddOutcome.stale);
    expect(cart.count, 0);
  });

  testWidgets('button hides when cart disabled or dish ineligible', (
    tester,
  ) async {
    final repo = _FakeCatalogRepository(
      onGetProduct: (_, _) async => _productDetail(),
    );
    final cart = LiveCart(repo);

    await tester.pumpWidget(
      _wrap(
        DiscoveryQuickAddButton(
          target: _discoveryProduct(),
          repository: repo,
          cart: null,
        ),
      ),
    );
    expect(find.text('Quick add'), findsNothing);

    await tester.pumpWidget(
      _wrap(
        DiscoveryQuickAddButton(
          target: _discoveryProduct(inStock: false),
          repository: repo,
          cart: cart,
        ),
      ),
    );
    expect(find.text('Quick add'), findsNothing);

    await tester.pumpWidget(
      _wrap(
        DiscoveryQuickAddButton(
          target: _discoveryProduct(requiresChoices: true),
          repository: repo,
          cart: cart,
        ),
      ),
    );
    expect(find.text('Quick add'), findsNothing);
  });

  testWidgets('button shows added confirmation or routes to required config', (
    tester,
  ) async {
    String? navigated;
    final repo = _FakeCatalogRepository(
      onGetProduct: (_, _) async => _productDetail(
        groups: const [
          ChoiceGroup(_group1, LocalizedText(ar: 'الحجم', en: 'Size'), 1, 1, [
            ProductChoice(
              _choice1,
              LocalizedText(ar: 'عادي', en: 'Regular'),
              0,
              true,
            ),
          ]),
        ],
      ),
    );
    final cart = LiveCart(repo);

    await tester.pumpWidget(
      _wrap(
        DiscoveryQuickAddButton(
          target: _discoveryProduct(),
          repository: repo,
          cart: cart,
          onConfigure: (route) => navigated = route,
        ),
      ),
    );
    await tester.tap(find.text('Quick add'));
    await tester.pumpAndSettle();
    expect(navigated, '/products/$_restA/$_dish1');
    expect(cart.count, 0);
  });

  test('discovery parser reads optional requires_choices strictly', () async {
    Future<List<DiscoveryTarget>> parse(Map<String, Object?> extra) {
      final product = <String, Object?>{
        'type': 'product',
        'id': _dish1,
        'restaurant': {
          'id': _restA,
          'slug': 'samboro-ramen',
          'name': {'ar': 'سامبورو رامن', 'en': 'Samboro Ramen'},
        },
        'name': {'ar': 'رامن ميسو', 'en': 'Miso Ramen'},
        'description': {'ar': 'مرق غني', 'en': 'Rich broth'},
        'price': {'amount': '49.00', 'currency': 'ILS'},
        'image_url': null,
        'availability': {'open': true, 'paused': false, 'in_stock': true},
        ...extra,
      };
      return HttpDiscoveryRepository(
        origin: 'https://catalog.example',
        client: MockClient(
          (_) async => http.Response.bytes(
            utf8.encode(
              jsonEncode({
                'items': [product],
              }),
            ),
            200,
            headers: {'content-type': 'application/json; charset=utf-8'},
          ),
        ),
      ).search(query: 'ramen');
    }

    expect(
      ((await parse({})).single as DiscoveryProduct).requiresChoices,
      isFalse,
    );
    expect(
      ((await parse({'requires_choices': false})).single as DiscoveryProduct)
          .requiresChoices,
      isFalse,
    );
    expect(
      ((await parse({'requires_choices': true})).single as DiscoveryProduct)
          .requiresChoices,
      isTrue,
    );
    for (final bad in <Object?>[null, 'true', 1]) {
      await expectLater(
        parse({'requires_choices': bad}),
        throwsFormatException,
      );
    }
  });
}

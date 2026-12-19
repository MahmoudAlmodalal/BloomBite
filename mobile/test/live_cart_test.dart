import 'dart:convert';

import 'package:bloombite/features/catalog/catalog_product.dart';
import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/features/commerce/live_cart.dart';
import 'package:bloombite/features/commerce/live_cart_screen.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

const _restA = 'a8265288-42e9-4c3d-8dd2-0512ba50c4bd';
const _restB = 'b8265288-42e9-4c3d-8dd2-0512ba50c4bd';
const _item1 = 'c6ca95d5-0332-4da3-9a9b-5347c602bff8';
const _item2 = 'c6ca95d5-0332-4da3-9a9b-5347c602bff9';
const _sizeGroup = '13852670-b512-4954-a33e-901d628fdc71';
const _regularChoice = '74d8c420-ea7c-46ac-8927-d360343fa2e8';
const _largeChoice = 'aac3c0d4-5a41-4a36-851b-78cff131ca8c';

const _sizeRegular = ProductChoice(
  _regularChoice,
  LocalizedText(ar: 'عادي', en: 'Regular'),
  0,
  true,
);
const _sizeLarge = ProductChoice(
  _largeChoice,
  LocalizedText(ar: 'كبير', en: 'Large'),
  500,
  true,
);
const _groupSize = ChoiceGroup(
  _sizeGroup,
  LocalizedText(ar: 'الحجم', en: 'Size'),
  1,
  1,
  [_sizeRegular, _sizeLarge],
);

Product _product({
  String id = _item1,
  String amount = '50.00',
  String currency = 'ILS',
  String en = 'Chicken Ramen',
  String ar = 'رامن الدجاج',
  List<ChoiceGroup> groups = const [_groupSize],
  bool open = true,
  bool paused = false,
  bool inStock = true,
  String revision = '1',
}) => Product(
  dish: Dish(
    id: id,
    name: LocalizedText(ar: ar, en: en),
    description: const LocalizedText(ar: 'مرق', en: 'Rich broth'),
    price: Price(amount: amount, currency: currency),
    imageUrl: null,
  ),
  revision: revision,
  open: open,
  paused: paused,
  inStock: inStock,
  groups: groups,
);

Map<String, dynamic> _serverLine({
  String restaurantId = _restA,
  String restaurantSlug = 'samboro-ramen',
  String itemId = _item1,
  int quantity = 1,
  String sizeId = _regularChoice,
  String sizeEn = 'Regular',
  String sizeAr = 'عادي',
  String nameEn = 'Chicken Ramen',
  String nameAr = 'رامن الدجاج',
  String currency = 'ILS',
  int unitCents = 5000,
}) {
  final totalCents = unitCents * quantity;
  final amount =
      '${totalCents ~/ 100}.${(totalCents % 100).toString().padLeft(2, '0')}';
  return {
    'restaurant_id': restaurantId,
    'restaurant_slug': restaurantSlug,
    'item_id': itemId,
    'quantity': quantity,
    'selections': [
      {'group_id': _sizeGroup, 'choice_id': sizeId},
    ],
    'name': {'en': nameEn, 'ar': nameAr},
    'choice_names': [
      {'en': sizeEn, 'ar': sizeAr},
    ],
    'currency': currency,
    'amount': amount,
  };
}

class _FakeCatalogRepo implements CatalogRepository {
  bool failCalculate = false;
  int calculateCalls = 0;

  Product _lookup(String restaurantId, String itemId) =>
      restaurantId == _restB
          ? _product(id: itemId, amount: '40.00', en: 'Burger', ar: 'برجر')
          : _product(id: itemId);

  @override
  Future<Price> calculate(
    String restaurantId,
    String itemId,
    int quantity,
    List<Map<String, String>> selections,
  ) async {
    calculateCalls++;
    if (failCalculate) throw const FormatException('calculate failed');
    final p = _lookup(restaurantId, itemId);
    var unit = p.dish.price.cents;
    for (final s in selections) {
      for (final g in p.groups) {
        if (g.id == s['group_id']) {
          for (final c in g.choices) {
            if (c.id == s['choice_id']) unit += c.delta;
          }
        }
      }
    }
    return Price(
      amount:
          '${(unit * quantity) ~/ 100}.${((unit * quantity) % 100).toString().padLeft(2, '0')}',
      currency: p.dish.price.currency,
    );
  }

  @override
  Future<Menu> getMenu(String slug) async => throw UnimplementedError();

  @override
  Future<Product> getProduct(String restaurantId, String itemId) async =>
      _lookup(restaurantId, itemId);

  @override
  Future<List<Restaurant>> listRestaurants() async => const [];
}

Map<String, dynamic> _accountJson(int id, {String email = 'user@example.com'}) {
  return {
    'id': id,
    'email': email,
    'name': 'User $id',
    'phone': '059900000$id',
    'has_photo': false,
    'language': 'en',
    'theme': 'light',
    'grant_id': 1,
    'grants': [
      {'id': 1, 'role': 'customer'},
    ],
  };
}

http.Response _json(Object body, [int status = 200]) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  status,
  headers: {'content-type': 'application/json; charset=utf-8'},
);

CustomerSession _makeSession(
  Future<http.Response> Function(http.Request request) handler,
) {
  return CustomerSession(
    web: true,
    origin: 'http://127.0.0.1:8000',
    changes: const Stream<void>.empty(),
    client: MockClient((request) async {
      if (request.url.path == '/api/v1/auth/csrf') {
        return _json({'csrfToken': 'test-csrf'});
      }
      return handler(request);
    }),
  );
}

Future<void> _signIn(CustomerSession session) async {
  await session.login('user@example.com', 'secret');
}

Widget _app(Widget home, {bool english = true}) => MaterialApp(
  locale: Locale(english ? 'en' : 'ar'),
  supportedLocales: const [Locale('ar'), Locale('en')],
  localizationsDelegates: GlobalMaterialLocalizations.delegates,
  routes: {
    '/cart': (_) => const Scaffold(body: Text('CART_ROUTE')),
  },
  home: home,
);

void main() {
  group('#56 signed-in server cart persistence', () {
    test('empty start loads empty server cart at revision 0', () async {
      var user = 1;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(user));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': 0, 'lines': []});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await pumpEventQueue();
      expect(cart.isSignedIn, isTrue);
      expect(cart.loaded, isTrue);
      expect(cart.revision, 0);
      expect(cart.lines, isEmpty);
      expect(cart.count, 0);
      expect(cart.subtotal, 0);
    });

    test('cross-device read loads server lines and subtotal', () async {
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({
            'revision': 3,
            'lines': [
              _serverLine(quantity: 2, sizeId: _largeChoice, sizeEn: 'Large', sizeAr: 'كبير', unitCents: 5500),
            ],
          });
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await pumpEventQueue();
      expect(cart.revision, 3);
      expect(cart.lines, hasLength(1));
      expect(cart.lines.first.quantity, 2);
      expect(cart.lines.first.restaurantSlug, 'samboro-ramen');
      expect(cart.subtotal, 11000);
      expect(cart.count, 2);
    });

    test('account isolation clears private cart on sign-out and never leaks to next user', () async {
      var activeUser = 1;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(
            _accountJson(activeUser, email: 'u$activeUser@example.com'),
          );
        }
        if (req.url.path == '/api/v1/auth/logout') {
          return _json({'ok': true});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          if (activeUser == 1) {
            return _json({
              'revision': 2,
              'lines': [_serverLine(quantity: 3, unitCents: 5000)],
            });
          }
          return _json({'revision': 0, 'lines': []});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await pumpEventQueue();
      expect(cart.lines, hasLength(1));
      expect(cart.subtotal, 15000);

      await session.logout();
      await pumpEventQueue();
      expect(cart.isSignedIn, isFalse);
      expect(cart.lines, isEmpty);
      expect(cart.savedLines, isEmpty);
      expect(cart.revision, 0);
      expect(cart.loaded, isFalse);

      activeUser = 2;
      await _signIn(session);
      await pumpEventQueue();
      expect(cart.isSignedIn, isTrue);
      expect(cart.lines, isEmpty);
      expect(cart.subtotal, 0);
    });

    test('duplicate retry reuses exact same mutation_id and payload without double add', () async {
      final posts = <Map<String, dynamic>>[];
      var failNextPost = true;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': 0, 'lines': []});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          posts.add(body);
          if (failNextPost) {
            failNextPost = false;
            throw http.ClientException('connection lost');
          }
          return _json({
            'revision': 1,
            'lines': [_serverLine(quantity: 1, unitCents: 5000)],
          });
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await pumpEventQueue();

      await expectLater(
        cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 1),
        throwsA(isA<Exception>()),
      );
      expect(cart.hasPendingMutation, isTrue);
      expect(cart.lines, isEmpty);
      final firstId = cart.pendingMutationId;
      expect(firstId, isNotNull);

      await cart.retryPendingMutation();
      expect(posts, hasLength(2));
      expect(posts[0]['mutation_id'], firstId);
      expect(posts[1]['mutation_id'], firstId);
      expect(posts[1]['revision'], posts[0]['revision']);
      expect(posts[1]['lines'], posts[0]['lines']);
      expect(cart.hasPendingMutation, isFalse);
      expect(cart.revision, 1);
      expect(cart.lines, hasLength(1));
      expect(cart.lines.first.quantity, 1);
    });

    test('stale revision 409 exposes conflict, preserves pending, and reloadServer recovers', () async {
      var serverRev = 1;
      var serverLines = [_serverLine(quantity: 1, unitCents: 5000)];
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': serverRev, 'lines': serverLines});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          if (body['revision'] != serverRev) {
            return _json({'error': 'stale_cart'}, 409);
          }
          serverRev++;
          return _json({'revision': serverRev, 'lines': serverLines});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await pumpEventQueue();
      expect(cart.revision, 1);

      // Another device updates the cart.
      serverRev = 2;
      serverLines = [
        _serverLine(quantity: 2, unitCents: 5000),
        _serverLine(itemId: _item2, nameEn: 'Spicy Ramen', nameAr: 'رامن حار', quantity: 1, unitCents: 5000),
      ];

      await expectLater(
        cart.add(_restA, _product(), {_sizeGroup: {_sizeLarge}}, 1),
        throwsA(isA<AccountError>().having((e) => e.code, 'code', 'stale_cart')),
      );
      expect(cart.hasConflict, isTrue);
      expect(cart.staleError, isTrue);
      expect(cart.errorCode, 'stale_cart');
      expect(cart.hasPendingMutation, isTrue);
      // Did not overwrite local snapshot with failed mutation.
      expect(cart.lines, hasLength(1));

      await cart.reloadServer();
      expect(cart.hasConflict, isFalse);
      expect(cart.staleError, isFalse);
      expect(cart.revision, 2);
      expect(cart.lines, hasLength(2));
      expect(cart.subtotal, 15000);
    });

    test('retry 409 error preserves pending mutation_id and retries cleanly', () async {
      final mutationIds = <String>[];
      var attempt = 0;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': 0, 'lines': []});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          mutationIds.add(body['mutation_id'] as String);
          attempt++;
          if (attempt == 1) {
            return _json({'error': 'retry'}, 409);
          }
          return _json({
            'revision': 1,
            'lines': [_serverLine(quantity: 1, unitCents: 5000)],
          });
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await pumpEventQueue();
      await expectLater(
        cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 1),
        throwsA(isA<AccountError>().having((e) => e.code, 'code', 'retry')),
      );
      expect(cart.hasConflict, isTrue);
      expect(cart.staleError, isTrue);
      expect(cart.hasPendingMutation, isTrue);

      await cart.retryPendingMutation();
      expect(mutationIds, hasLength(2));
      expect(mutationIds[0], mutationIds[1]);
      expect(cart.hasConflict, isFalse);
      expect(cart.lines, hasLength(1));
    });

    test('invalid_cart 400 and mixed-currency server responses are rejected', () async {
      var mode = 'invalid';
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          if (mode == 'mixed') {
            return _json({
              'revision': 1,
              'lines': [
                _serverLine(currency: 'ILS', unitCents: 5000),
                _serverLine(itemId: _item2, currency: 'USD', unitCents: 1500),
              ],
            });
          }
          return _json({'revision': 0, 'lines': []});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          return _json({'error': 'invalid_cart'}, 400);
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await pumpEventQueue();
      await expectLater(
        cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 1),
        throwsA(isA<AccountError>().having((e) => e.code, 'code', 'invalid_cart')),
      );
      expect(cart.errorCode, 'invalid_cart');
      expect(cart.lines, isEmpty);

      mode = 'mixed';
      await expectLater(cart.loadServer(), throwsA(isA<FormatException>()));
      expect(cart.lines, isEmpty);
    });
  });

  group('#57 edit cart lines and confirm restaurant replacement', () {
    test('edit choices merges matching configurations and enforces 99 bound', () async {
      final repo = _FakeCatalogRepo();
      final cart = LiveCart(repo);
      addTearDown(cart.dispose);

      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 2);
      await cart.add(_restA, _product(), {_sizeGroup: {_sizeLarge}}, 1);
      expect(cart.lines, hasLength(2));

      // Edit Regular -> Large: merges into 3 x Large.
      await cart.replaceLine(
        cart.lines.first,
        _restA,
        _product(),
        {_sizeGroup: {_sizeLarge}},
        2,
      );
      expect(cart.lines, hasLength(1));
      expect(cart.lines.first.quantity, 3);
      expect(cart.subtotal, 16500);

      // Merging over 99 fails without modifying cart.
      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 97);
      expect(cart.lines, hasLength(2));
      await expectLater(
        cart.replaceLine(
          cart.lines[1],
          _restA,
          _product(),
          {_sizeGroup: {_sizeLarge}},
          97,
        ),
        throwsA(isA<Exception>()),
      );
      expect(cart.lines, hasLength(2));
      expect(cart.lines[0].quantity, 3);
      expect(cart.lines[1].quantity, 97);
    });

    test('signed-in edit choices and remove send single atomic POST', () async {
      final posts = <Map<String, dynamic>>[];
      var rev = 1;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({
            'revision': rev,
            'lines': [
              _serverLine(quantity: 1, sizeId: _regularChoice, unitCents: 5000),
              _serverLine(quantity: 2, sizeId: _largeChoice, sizeEn: 'Large', sizeAr: 'كبير', unitCents: 5500),
            ],
          });
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          posts.add(body);
          rev++;
          final rawLines = body['lines'] as List;
          final repriced = rawLines.map((l) {
            final isLarge = jsonEncode(l['selections']).contains(_largeChoice);
            return _serverLine(
              quantity: l['quantity'] as int,
              sizeId: isLarge ? _largeChoice : _regularChoice,
              sizeEn: isLarge ? 'Large' : 'Regular',
              sizeAr: isLarge ? 'كبير' : 'عادي',
              unitCents: isLarge ? 5500 : 5000,
            );
          }).toList();
          return _json({'revision': rev, 'lines': repriced});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await pumpEventQueue();
      expect(cart.lines, hasLength(2));

      // Edit first line to match second line.
      await cart.replaceLine(
        cart.lines.first,
        _restA,
        _product(),
        {_sizeGroup: {_sizeLarge}},
        1,
      );
      expect(posts, hasLength(1));
      expect((posts.first['lines'] as List), hasLength(1));
      expect(cart.lines, hasLength(1));
      expect(cart.lines.first.quantity, 3);
      expect(cart.subtotal, 16500);

      // Update quantity to 4.
      await cart.updateQuantity(cart.lines.first, 4);
      expect(cart.lines.first.quantity, 4);
      expect(cart.subtotal, 22000);

      // Bound checks.
      await expectLater(cart.updateQuantity(cart.lines.first, 0), throwsA(isA<Exception>()));
      await expectLater(cart.updateQuantity(cart.lines.first, 100), throwsA(isA<Exception>()));

      // Remove last line.
      await cart.remove(cart.lines.first);
      expect(cart.lines, isEmpty);
      expect(cart.subtotal, 0);
    });

    testWidgets('LiveCartScreen supports qty +/- bounded 1..99, remove last line, and checkout button', (tester) async {
      final repo = _FakeCatalogRepo();
      final cart = LiveCart(repo);
      addTearDown(cart.dispose);
      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 1);

      await tester.pumpWidget(_app(LiveCartScreen(cart: cart, session: null)));
      await tester.pumpAndSettle();
      expect(find.text('1 × Chicken Ramen'), findsOneWidget);
      expect(find.text('50.00 ILS'), findsNWidgets(2));

      // Increase quantity.
      await tester.tap(find.bySemanticsLabel('Increase quantity'));
      await tester.pumpAndSettle();
      expect(find.text('2 × Chicken Ramen'), findsOneWidget);
      expect(find.text('100.00 ILS'), findsNWidgets(2));

      // Decrease quantity.
      await tester.tap(find.bySemanticsLabel('Decrease quantity'));
      await tester.pumpAndSettle();
      expect(find.text('1 × Chicken Ramen'), findsOneWidget);

      // Remove last line -> empty cart with Browse restaurants and NO checkout CTA.
      await tester.tap(find.text('Remove'));
      await tester.pumpAndSettle();
      expect(find.text('Your cart is empty'), findsOneWidget);
      expect(find.text('Browse restaurants'), findsOneWidget);
      expect(find.text('Sign in to checkout'), findsNothing);
      expect(find.text('Proceed to checkout'), findsNothing);
    });

    testWidgets('LiveCartScreen shows Proceed to checkout when signed in with valid non-empty cart', (tester) async {
      var checkoutTapped = false;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': 1, 'lines': [_serverLine(quantity: 1, unitCents: 5000)]});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await tester.pumpWidget(
        _app(
          LiveCartScreen(
            cart: cart,
            session: session,
            onCheckout: () => checkoutTapped = true,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Proceed to checkout'), findsOneWidget);
      await tester.tap(find.text('Proceed to checkout'));
      expect(checkoutTapped, isTrue);
    });

    testWidgets('LiveCartScreen Edit choices opens pre-selected product and saves update', (tester) async {
      final repo = _FakeCatalogRepo();
      final cart = LiveCart(repo);
      addTearDown(cart.dispose);
      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 2);

      await tester.pumpWidget(_app(LiveCartScreen(cart: cart, session: null)));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Edit choices'));
      await tester.pumpAndSettle();

      // Pre-selected quantity is 2 and Regular is checked.
      expect(find.text('2'), findsOneWidget);
      expect(find.text('Save changes'), findsOneWidget);
      await tester.tap(find.text('Large'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Save changes'));
      await tester.pumpAndSettle();

      expect(cart.lines, hasLength(1));
      expect(cart.lines.first.quantity, 2);
      expect(find.text('Large'), findsOneWidget);
      expect(find.text('110.00 ILS'), findsNWidgets(2));
    });

    testWidgets('restaurant replacement dialog cancel, fail, and confirm atomically', (tester) async {
      final repo = _FakeCatalogRepo();
      final cart = LiveCart(repo);
      addTearDown(cart.dispose);
      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 1);

      final otherProduct = _product(
        id: _item2,
        amount: '40.00',
        en: 'Burger',
        ar: 'برجر',
      );
      await tester.pumpWidget(
        _app(
          Scaffold(
            body: CatalogProduct(
              product: otherProduct,
              restaurantId: _restB,
              cart: cart,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Pick required size and tap Add to cart.
      await tester.tap(find.text('Regular'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add to cart'));
      await tester.pumpAndSettle();
      expect(find.text('Replace current cart?'), findsOneWidget);

      // Cancel preserves original cart.
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(cart.lines, hasLength(1));
      expect(cart.lines.first.restaurantId, _restA);

      // Fail preserves original cart.
      repo.failCalculate = true;
      await tester.tap(find.text('Add to cart'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Replace cart'));
      await tester.pumpAndSettle();
      expect(cart.lines, hasLength(1));
      expect(cart.lines.first.restaurantId, _restA);
      expect(find.text('Could not validate your selection. Try again.'), findsOneWidget);

      // Confirm succeeds atomically.
      repo.failCalculate = false;
      await tester.tap(find.text('Add to cart'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Replace cart'));
      await tester.pumpAndSettle();
      expect(cart.lines, hasLength(1));
      expect(cart.lines.first.restaurantId, _restB);
      expect(cart.lines.first.itemId, _item2);
      expect(cart.subtotal, 4000);
      expect(find.text('CART_ROUTE'), findsOneWidget);
    });
  });

  group('#58 reconcile guest and saved carts on sign-in', () {
    test('empty saved cart auto-imports guest lines with stable mutation_id and no double import on retry', () async {
      final posts = <Map<String, dynamic>>[];
      var failFirst = true;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': 0, 'lines': []});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          posts.add(body);
          if (failFirst) {
            failFirst = false;
            return _json({'error': 'retry'}, 409);
          }
          return _json({'revision': 1, 'lines': [_serverLine(quantity: 2, unitCents: 5000)]});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 2);
      expect(cart.guestLines, hasLength(1));

      await _signIn(session);
      await pumpEventQueue();
      // Auto-import failed with retry: guest lines & pending mutation_id preserved!
      expect(posts, hasLength(1));
      expect(cart.guestLines, hasLength(1));
      expect(cart.hasPendingMutation, isTrue);
      expect(cart.hasConflict, isTrue);
      final importId = posts.first['mutation_id'] as String;
      expect(cart.pendingMutationId, importId);

      await cart.retryPendingMutation();
      expect(posts, hasLength(2));
      expect(posts[1]['mutation_id'], importId);
      expect(cart.guestLines, isEmpty);
      expect(cart.lines, hasLength(1));
      expect(cart.lines.first.quantity, 2);
      expect(cart.reconciliationNeeded, isFalse);
    });

    test('empty guest cart leaves saved cart untouched', () async {
      var postCalled = false;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': 4, 'lines': [_serverLine(quantity: 1, unitCents: 5000)]});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          postCalled = true;
          return _json({});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await pumpEventQueue();
      expect(postCalled, isFalse);
      expect(cart.reconciliationNeeded, isFalse);
      expect(cart.revision, 4);
      expect(cart.lines, hasLength(1));
    });

    testWidgets('same-restaurant conflict review supports explicit merge, keep saved, and replace', (tester) async {
      final posts = <Map<String, dynamic>>[];
      var serverLines = [_serverLine(quantity: 2, unitCents: 5000)];
      var serverRev = 1;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': serverRev, 'lines': serverLines});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          posts.add(body);
          serverRev++;
          serverLines = (body['lines'] as List)
              .map((l) => _serverLine(quantity: l['quantity'] as int, unitCents: 5000))
              .toList();
          return _json({'revision': serverRev, 'lines': serverLines});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 3);
      await _signIn(session);
      await tester.pumpWidget(_app(LiveCartScreen(cart: cart, session: session)));
      await tester.pumpAndSettle();

      expect(cart.reconciliationNeeded, isTrue);
      expect(cart.canMergeGuest, isTrue);
      expect(posts, isEmpty);

      expect(find.text('Review saved and guest carts'), findsOneWidget);
      expect(find.text('Saved cart'), findsOneWidget);
      expect(find.text('Guest cart'), findsOneWidget);
      expect(find.text('Merge carts'), findsOneWidget);
      expect(find.text('Keep saved cart'), findsOneWidget);
      expect(find.text('Replace with guest cart'), findsOneWidget);

      await tester.tap(find.text('Merge carts'));
      await tester.pumpAndSettle();
      expect(posts, hasLength(1));
      expect(cart.reconciliationNeeded, isFalse);
      expect(cart.guestLines, isEmpty);
      expect(cart.lines, hasLength(1));
      expect(cart.lines.first.quantity, 5);
    });

    test('merge enforces 99 quantity bound without clearing guest or saved carts', () async {
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': 1, 'lines': [_serverLine(quantity: 60, unitCents: 5000)]});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 50);
      await _signIn(session);
      await pumpEventQueue();
      expect(cart.reconciliationNeeded, isTrue);

      await expectLater(cart.mergeGuestCart(), throwsA(isA<Exception>()));
      expect(cart.reconciliationNeeded, isTrue);
      expect(cart.guestLines.first.quantity, 50);
      expect(cart.savedLines.first.quantity, 60);
    });

    testWidgets('different-restaurant conflict shows Keep saved and Replace ONLY (no Merge)', (tester) async {
      final posts = <Map<String, dynamic>>[];
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({
            'revision': 1,
            'lines': [_serverLine(restaurantId: _restA, quantity: 1, unitCents: 5000)],
          });
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          posts.add(body);
          return _json({
            'revision': 2,
            'lines': [
              _serverLine(
                restaurantId: _restB,
                restaurantSlug: 'burger-spot',
                itemId: _item2,
                nameEn: 'Burger',
                nameAr: 'برجر',
                quantity: 1,
                unitCents: 4000,
              ),
            ],
          });
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await cart.add(
        _restB,
        _product(id: _item2, amount: '40.00', en: 'Burger', ar: 'برجر'),
        {_sizeGroup: {_sizeRegular}},
        1,
      );
      await _signIn(session);
      await tester.pumpWidget(_app(LiveCartScreen(cart: cart, session: session)));
      await tester.pumpAndSettle();

      expect(cart.reconciliationNeeded, isTrue);
      expect(cart.canMergeGuest, isFalse);

      expect(find.text('Merge carts'), findsNothing);
      expect(find.text('Keep saved cart'), findsOneWidget);
      expect(find.text('Replace with guest cart'), findsOneWidget);

      await tester.ensureVisible(find.text('Replace with guest cart'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Replace with guest cart'));
      await tester.pumpAndSettle();
      expect(posts, hasLength(1));
      expect(cart.reconciliationNeeded, isFalse);
      expect(cart.guestLines, isEmpty);
      expect(cart.lines.first.restaurantId, _restB);
    });

    test('keep saved discards guest lines without posting', () async {
      var posted = false;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': 1, 'lines': [_serverLine(quantity: 1, unitCents: 5000)]});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          posted = true;
          return _json({});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await cart.add(_restB, _product(id: _item2, amount: '40.00'), {_sizeGroup: {_sizeRegular}}, 1);
      await _signIn(session);
      await pumpEventQueue();
      expect(cart.reconciliationNeeded, isTrue);

      cart.keepSavedCart();
      expect(posted, isFalse);
      expect(cart.reconciliationNeeded, isFalse);
      expect(cart.guestLines, isEmpty);
      expect(cart.lines.first.restaurantId, _restA);
    });

    test('stale 409 during auto-import preserves guest lines and reloadServer switches to reconciliation', () async {
      var getCount = 0;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          getCount++;
          if (getCount == 1) {
            return _json({'revision': 0, 'lines': []});
          }
          return _json({'revision': 1, 'lines': [_serverLine(quantity: 1, unitCents: 5000)]});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          return _json({'error': 'stale_cart'}, 409);
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 2);
      await _signIn(session);
      await pumpEventQueue();

      expect(cart.hasConflict, isTrue);
      expect(cart.guestLines, hasLength(1));
      expect(cart.pendingMutationId, isNotNull);

      await cart.reloadServer();
      expect(cart.hasConflict, isFalse);
      expect(cart.reconciliationNeeded, isTrue);
      expect(cart.guestLines, hasLength(1));
      expect(cart.savedLines, hasLength(1));
      expect(cart.canMergeGuest, isTrue);
    });

    test('logout clears unresolved guest lines, pendingImportId, and reconciliationNeeded', () async {
      var activeUser = 1;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(activeUser, email: 'u$activeUser@example.com'));
        }
        if (req.url.path == '/api/v1/auth/logout') {
          return _json({'ok': true});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          if (activeUser == 1) {
            return _json({'revision': 1, 'lines': [_serverLine(quantity: 1, unitCents: 5000)]});
          }
          return _json({'revision': 0, 'lines': []});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 2);
      await _signIn(session);
      await pumpEventQueue();
      expect(cart.reconciliationNeeded, isTrue);
      expect(cart.guestLines, hasLength(1));

      await session.logout();
      await pumpEventQueue();
      expect(cart.guestLines, isEmpty);
      expect(cart.reconciliationNeeded, isFalse);
      expect(cart.pendingMutationId, isNull);

      activeUser = 2;
      await _signIn(session);
      await pumpEventQueue();
      expect(cart.lines, isEmpty);
      expect(cart.guestLines, isEmpty);
      expect(cart.reconciliationNeeded, isFalse);
    });

    test('mergeGuestCart and replaceWithGuestCart only reuse mutationId when kind, revision, and lines match', () async {
      final posts = <Map<String, dynamic>>[];
      var serverRev = 1;
      var failPost = true;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({
            'revision': serverRev,
            'lines': [_serverLine(quantity: 1, unitCents: 5000)],
          });
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          posts.add(body);
          if (failPost) {
            failPost = false;
            throw http.ClientException('offline');
          }
          return _json({'revision': serverRev + 1, 'lines': [_serverLine(quantity: 2, unitCents: 5000)]});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 1);
      await _signIn(session);
      await pumpEventQueue();

      // First merge fails -> keeps pending mutation.
      await expectLater(cart.mergeGuestCart(), throwsA(isA<Exception>()));
      final mergeId1 = posts[0]['mutation_id'] as String;
      // Expect random hex suffix (> 3 underscore-separated parts).
      expect(mergeId1.split('_').length, greaterThanOrEqualTo(4));

      // Retrying with identical kind/revision/lines reuses mutation_id.
      failPost = true;
      await expectLater(cart.mergeGuestCart(), throwsA(isA<Exception>()));
      expect(posts[1]['mutation_id'], mergeId1);

      // Switching to replaceWithGuestCart (different kind/lines) gets a fresh mutation_id.
      failPost = true;
      await expectLater(cart.replaceWithGuestCart(), throwsA(isA<Exception>()));
      final replaceId = posts[2]['mutation_id'] as String;
      expect(replaceId, isNot(mergeId1));

      // If server revision changes on reload, next replace gets a fresh mutation_id.
      serverRev = 2;
      await cart.reloadServer();
      await cart.replaceWithGuestCart();
      expect(posts[3]['mutation_id'], isNot(replaceId));
      expect(posts[3]['revision'], 2);
    });

    test('updateQuantity sets errorCode on calculate failure and notifies listeners', () async {
      final repo = _FakeCatalogRepo();
      final cart = LiveCart(repo);
      addTearDown(cart.dispose);
      var notifications = 0;
      cart.addListener(() => notifications++);

      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 1);
      final before = notifications;
      repo.failCalculate = true;

      await expectLater(
        cart.updateQuantity(cart.lines.first, 2),
        throwsA(isA<FormatException>()),
      );
      expect(cart.errorCode, 'calculate_failed');
      expect(notifications, greaterThan(before));
    });

    testWidgets('CatalogProduct shows stale-cart recovery and Reload cart on 409 stale_cart', (tester) async {
      var serverRev = 1;
      var serverLines = [_serverLine(quantity: 1, unitCents: 5000)];
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': serverRev, 'lines': serverLines});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          if (body['revision'] != serverRev) {
            return _json({'error': 'stale_cart'}, 409);
          }
          serverRev++;
          return _json({'revision': serverRev, 'lines': serverLines});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);

      await tester.pumpWidget(
        _app(
          Scaffold(
            body: CatalogProduct(
              product: _product(),
              restaurantId: _restA,
              cart: cart,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      // Another device advances revision after initial cart load.
      serverRev = 2;
      await tester.tap(find.text('Regular'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Add to cart'));
      await tester.tap(find.text('Add to cart'));
      await tester.pumpAndSettle();

      expect(
        find.text('Your cart changed on another device. Reload to continue.'),
        findsOneWidget,
      );
      final reloadBtn = find.widgetWithText(OutlinedButton, 'Reload cart');
      expect(reloadBtn, findsOneWidget);

      await tester.ensureVisible(reloadBtn);
      await tester.tap(reloadBtn);
      await tester.pumpAndSettle();
      expect(cart.revision, 2);
      expect(
        find.text('Your cart changed on another device. Reload to continue.'),
        findsNothing,
      );

      // Subsequent add succeeds and navigates to cart.
      await tester.ensureVisible(find.text('Add to cart'));
      await tester.tap(find.text('Add to cart'));
      await tester.pumpAndSettle();
      expect(find.text('CART_ROUTE'), findsOneWidget);
    });

    testWidgets('CatalogProduct shows max 99 error on CartQuantityBoundException', (tester) async {
      final cart = LiveCart(_FakeCatalogRepo());
      addTearDown(cart.dispose);
      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 99);

      await tester.pumpWidget(
        _app(
          Scaffold(
            body: CatalogProduct(
              product: _product(),
              restaurantId: _restA,
              cart: cart,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Regular'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add to cart'));
      await tester.pumpAndSettle();

      expect(find.text('Maximum 99 items allowed.'), findsOneWidget);
    });

    testWidgets('LiveCartScreen shows Reload cart conflict banner on stale edit and recovers', (tester) async {
      var serverRev = 1;
      var serverLines = [_serverLine(quantity: 1, unitCents: 5000)];
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': serverRev, 'lines': serverLines});
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          return _json({'error': 'stale_cart'}, 409);
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await tester.pumpWidget(_app(LiveCartScreen(cart: cart, session: session)));
      await tester.pumpAndSettle();

      serverRev = 2;
      serverLines = [_serverLine(quantity: 3, unitCents: 5000)];
      await tester.tap(find.bySemanticsLabel('Increase quantity'));
      await tester.pumpAndSettle();

      expect(
        find.text('Your cart changed on another device. Reload to see the latest version.'),
        findsOneWidget,
      );
      expect(find.widgetWithText(FilledButton, 'Reload cart'), findsOneWidget);
      expect(
        tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Proceed to checkout')).onPressed,
        isNull,
      );

      await tester.tap(find.widgetWithText(FilledButton, 'Reload cart'));
      await tester.pumpAndSettle();
      expect(cart.revision, 2);
      expect(find.text('3 × Chicken Ramen'), findsOneWidget);
      expect(find.widgetWithText(FilledButton, 'Reload cart'), findsNothing);
    });

    testWidgets('signed-in restaurant replacement dialog supports cancel and confirm', (tester) async {
      final posts = <Map<String, dynamic>>[];
      var serverRev = 1;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({
            'revision': serverRev,
            'lines': [_serverLine(restaurantId: _restA, quantity: 1, unitCents: 5000)],
          });
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'POST') {
          final body = jsonDecode(req.body) as Map<String, dynamic>;
          posts.add(body);
          serverRev++;
          return _json({
            'revision': serverRev,
            'lines': [
              _serverLine(
                restaurantId: _restB,
                restaurantSlug: 'burger-spot',
                itemId: _item2,
                nameEn: 'Burger',
                nameAr: 'برجر',
                quantity: 1,
                unitCents: 4000,
              ),
            ],
          });
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      final otherProduct = _product(id: _item2, amount: '40.00', en: 'Burger', ar: 'برجر');
      await tester.pumpWidget(
        _app(
          Scaffold(
            body: CatalogProduct(
              product: otherProduct,
              restaurantId: _restB,
              cart: cart,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Regular'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add to cart'));
      await tester.pumpAndSettle();
      expect(find.text('Replace current cart?'), findsOneWidget);

      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(posts, isEmpty);
      expect(cart.lines.first.restaurantId, _restA);

      await tester.tap(find.text('Add to cart'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Replace cart'));
      await tester.pumpAndSettle();
      expect(posts, hasLength(1));
      expect(cart.lines.first.restaurantId, _restB);
      expect(find.text('CART_ROUTE'), findsOneWidget);
    });

    testWidgets('LiveCartScreen shows feedback when mergeGuestCart exceeds 99 items', (tester) async {
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          return _json({'revision': 1, 'lines': [_serverLine(quantity: 60, unitCents: 5000)]});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await cart.add(_restA, _product(), {_sizeGroup: {_sizeRegular}}, 50);
      await _signIn(session);
      await tester.pumpWidget(_app(LiveCartScreen(cart: cart, session: session)));
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text('Merge carts'));
      await tester.tap(find.text('Merge carts'));
      await tester.pumpAndSettle();

      expect(cart.errorCode, 'quantity_limit');
      await tester.drag(find.byType(ListView), const Offset(0, 600));
      await tester.pumpAndSettle();
      expect(find.text('Maximum quantity is 99 items.'), findsOneWidget);
      expect(cart.reconciliationNeeded, isTrue);
    });

    testWidgets('LiveCartScreen shows error banner and Retry when loadServer fails after sign-in', (tester) async {
      var failLoad = true;
      final session = _makeSession((req) async {
        if (req.url.path == '/api/v1/auth/login') {
          return _json(_accountJson(1));
        }
        if (req.url.path == '/api/v1/account/cart' && req.method == 'GET') {
          if (failLoad) {
            failLoad = false;
            throw http.ClientException('network down');
          }
          return _json({'revision': 2, 'lines': [_serverLine(quantity: 1, unitCents: 5000)]});
        }
        throw StateError('${req.method} ${req.url.path}');
      });
      final cart = LiveCart(_FakeCatalogRepo(), session: session);
      addTearDown(() {
        cart.dispose();
        session.dispose();
      });

      await _signIn(session);
      await tester.pumpWidget(_app(LiveCartScreen(cart: cart, session: session)));
      await tester.pumpAndSettle();

      expect(find.text('Could not load your cart. Try again.'), findsOneWidget);
      expect(find.text('Your cart is empty'), findsNothing);
      final retryBtn = find.widgetWithText(FilledButton, 'Retry');
      expect(retryBtn, findsOneWidget);

      await tester.tap(retryBtn);
      await tester.pumpAndSettle();
      expect(find.text('Could not load your cart. Try again.'), findsNothing);
      expect(find.text('1 × Chicken Ramen'), findsOneWidget);
    });
  });
}

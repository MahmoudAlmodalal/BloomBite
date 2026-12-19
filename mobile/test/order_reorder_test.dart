import 'dart:convert';

import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/features/orders/order_reorder_button.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

import 'checkout_quote_test.dart' show reply;
import 'identity_test.dart' show account;

Future<CustomerSession> signedInSession(
  Future<http.Response> Function(http.Request) handler,
) async {
  final session = CustomerSession(
    client: MockClient((request) async {
      if (request.url.path.endsWith('/native-login')) {
        return reply({...account, 'token': 'device'});
      }
      return handler(request);
    }),
  );
  await session.login('ada@example.org', 'pass');
  return session;
}

Widget wrap(Widget child, {Locale locale = const Locale('en')}) => MaterialApp(
  locale: locale,
  supportedLocales: const [Locale('ar'), Locale('en')],
  localizationsDelegates: GlobalMaterialLocalizations.delegates,
  home: Scaffold(body: Center(child: child)),
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  const orderId = '11111111-1111-4111-8111-111111111111';

  testWidgets('clean reorder posts to reorder endpoint and calls onOpenCart', (
    tester,
  ) async {
    String? postedPath;
    Map<String, dynamic>? postedBody;
    var openedCart = false;

    final session = await signedInSession((request) async {
      postedPath = request.url.path;
      postedBody = jsonDecode(request.body) as Map<String, dynamic>;
      return reply({
        'cart': {'revision': 2, 'lines': []},
        'added': [
          {
            'item_id': 'item-1',
            'name': {'en': 'Chicken Ramen', 'ar': 'رامن الدجاج'},
            'amount': '49.00',
            'currency': 'ILS',
          },
        ],
        'skipped': [],
        'repriced': [],
      });
    });
    addTearDown(session.dispose);

    await tester.pumpWidget(
      wrap(
        OrderReorderButton(
          session: session,
          orderId: orderId,
          onOpenCart: () => openedCart = true,
        ),
      ),
    );

    await tester.tap(find.text('Reorder'));
    await tester.pumpAndSettle();

    expect(postedPath, '/api/v1/account/orders/$orderId/reorder');
    expect(postedBody, {'replace_cart': false});
    expect(openedCart, isTrue);
  });

  testWidgets(
    'shows skipped and repriced notices before navigating to cart',
    (tester) async {
      var openedCart = false;
      final session = await signedInSession((request) async {
        return reply({
          'cart': {'revision': 3, 'lines': []},
          'added': [
            {
              'item_id': 'item-1',
              'name': {'en': 'Chicken Ramen', 'ar': 'رامن الدجاج'},
              'amount': '60.00',
              'currency': 'ILS',
            },
          ],
          'skipped': [
            {
              'item_id': 'item-2',
              'name': {'en': 'Gyoza', 'ar': 'غيوزا'},
              'reason': 'sold_out',
            },
          ],
          'repriced': [
            {
              'item_id': 'item-1',
              'name': {'en': 'Chicken Ramen', 'ar': 'رامن الدجاج'},
              'previous_amount': '49.00',
              'current_amount': '60.00',
              'currency': 'ILS',
            },
          ],
        });
      });
      addTearDown(session.dispose);

      await tester.pumpWidget(
        wrap(
          OrderReorderButton(
            session: session,
            orderId: orderId,
            onOpenCart: () => openedCart = true,
          ),
        ),
      );

      await tester.tap(find.text('Reorder'));
      await tester.pumpAndSettle();

      expect(openedCart, isFalse);
      expect(find.textContaining('Gyoza'), findsOneWidget);
      expect(find.textContaining('Sold out'), findsOneWidget);
      expect(find.textContaining('Chicken Ramen'), findsOneWidget);
      expect(find.textContaining('49.00'), findsOneWidget);
      expect(find.textContaining('60.00'), findsOneWidget);

      await tester.tap(find.text('Go to cart'));
      await tester.pumpAndSettle();
      expect(openedCart, isTrue);
    },
  );

  testWidgets(
    '409 cart_restaurant_conflict prompts confirmation and retries with replace_cart: true',
    (tester) async {
      final payloads = <Map<String, dynamic>>[];
      var openedCart = false;

      final session = await signedInSession((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        payloads.add(body);
        if (body['replace_cart'] != true) {
          return reply({
            'error': 'cart_restaurant_conflict',
            'current_restaurant_id': 'rest-b',
            'order_restaurant_id': 'rest-a',
          }, 409);
        }
        return reply({
          'cart': {'revision': 4, 'lines': []},
          'added': [
            {
              'item_id': 'item-1',
              'name': {'en': 'Chicken Ramen', 'ar': 'رامن الدجاج'},
              'amount': '49.00',
              'currency': 'ILS',
            },
          ],
          'skipped': [],
          'repriced': [],
        });
      });
      addTearDown(session.dispose);

      await tester.pumpWidget(
        wrap(
          OrderReorderButton(
            session: session,
            orderId: orderId,
            onOpenCart: () => openedCart = true,
          ),
        ),
      );

      await tester.tap(find.text('Reorder'));
      await tester.pumpAndSettle();

      expect(payloads, [
        {'replace_cart': false},
      ]);
      expect(openedCart, isFalse);
      expect(
        find.textContaining('another restaurant'),
        findsOneWidget,
      );

      await tester.tap(find.text('Replace cart'));
      await tester.pumpAndSettle();

      expect(payloads, [
        {'replace_cart': false},
        {'replace_cart': true},
      ]);
      expect(openedCart, isTrue);
    },
  );
}

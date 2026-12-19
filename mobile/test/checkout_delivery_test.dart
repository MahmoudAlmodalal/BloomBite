import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/features/commerce/cart_screen.dart';
import 'package:bloombite/features/commerce/cart_shell.dart';
import 'package:bloombite/features/commerce/checkout_screen.dart';
import 'package:bloombite/features/commerce/demo_cart.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

import 'address_book_test.dart' show home;
import 'catalog_repository_test.dart' show id, restaurant;
import 'destination_test.dart' show tap;
import 'identity_test.dart' show account, reply;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  testWidgets(
    'checkout checks the chosen restaurant and preserves lines and the default across address switches',
    (tester) async {
      final work = {
        ...home,
        'id': 8,
        'name': 'Work',
        'is_default': false,
        'address': 'Office',
        'latitude': '36.100000',
      };
      const terms = {
        'eligible': true,
        'mode': 'merchant',
        'fee': '4.50',
        'minimum_subtotal': '30.00',
        'currency': 'ILS',
      };
      final checks = <AccountData>[];
      final lateWork = Completer<http.Response>();
      var delayWork = false;
      var outage = false;
      var platform = false;
      final session = CustomerSession(
        client: MockClient((request) async {
          if (request.url.path.endsWith('/native-login')) {
            return reply({...account, 'token': 'device'});
          }
          if (request.url.path.endsWith('/addresses')) {
            expect(request.method, 'GET');
            return reply({
              'addresses': [home, work],
            });
          }
          expect(request.url.path, '/api/v1/account/coverage');
          final data = jsonDecode(request.body) as AccountData;
          checks.add(data);
          if (data['address_id'] == 8) {
            if (delayWork) return lateWork.future;
            return reply({'eligible': false});
          }
          if (outage) return reply({'error': 'coverage_unavailable'}, 503);
          if (platform) {
            return reply({...terms, 'mode': 'platform', 'fee': '7.00'});
          }
          return reply(terms);
        }),
      );
      await session.login('ada@example.org', 'pass');
      addTearDown(session.dispose);
      final repository = HttpCatalogRepository(
        client: MockClient(
          (request) async => http.Response.bytes(
            utf8.encode(
              jsonEncode({
                'items': [restaurant],
              }),
            ),
            200,
            headers: {'content-type': 'application/json'},
          ),
        ),
      );
      final cart = DemoCart.empty()
        ..addPizza((
          key: 'pizza:medium:classic:cheese',
          descriptionEn: 'Medium • Classic crust • Extra cheese',
          descriptionAr: 'وسط • جبنة إضافية',
          unitPrice: 25,
          quantity: 3,
        ))
        ..addPopular(DemoDish.burger);
      await tester.pumpWidget(
        MaterialApp(
          home: CartScreen(
            cart: cart,
            preview: false,
            onCheckout: (_) => CheckoutScreen(
              cart: cart,
              preview: false,
              session: session,
              repository: repository,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tap(tester, 'Continue to payment');
      expect(checks, isEmpty);
      expect(find.text('Choose a restaurant'), findsOneWidget);
      await tester.tap(find.byType(DropdownButton<String>));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Ramen').last);
      await tester.pumpAndSettle();
      expect(find.text('Delivery fee 4.50 ILS'), findsOneWidget);
      expect(checks.single, {
        'restaurant_id': id,
        'address_id': 7,
        'revision': 1,
      });
      Future<void> switchAddress({required bool work}) async {
        await tap(tester, 'Change address');
        expect(find.text('Default'), findsOneWidget);
        final choices = find.text('Use address');
        final target = work ? choices.last : choices.first;
        await tester.ensureVisible(target);
        await tester.pumpAndSettle();
        await tester.tap(target);
        await tester.pumpAndSettle();
        await tester.drag(find.byType(ListView).first, const Offset(0, 700));
        await tester.pumpAndSettle();
      }

      await switchAddress(work: true);
      expect(checks.last['address_id'], 8);
      expect(find.text('Outside the delivery area.'), findsOneWidget);
      expect(find.text('Delivery fee 4.50 ILS'), findsNothing);
      await switchAddress(work: false);
      expect(find.text('Minimum order 30.00 ILS'), findsOneWidget);
      delayWork = true;
      await switchAddress(work: true);
      expect(find.text('Checking delivery…'), findsOneWidget);
      expect(find.textContaining('ILS'), findsNothing);
      outage = true;
      await switchAddress(work: false);
      expect(find.text('Could not check delivery.'), findsOneWidget);
      outage = false;
      platform = true;
      await tap(tester, 'Retry');
      expect(find.text('Platform delivery'), findsOneWidget);
      lateWork.complete(reply({'eligible': false}));
      await tester.pumpAndSettle();
      expect(find.text('Delivery fee 7.00 ILS'), findsOneWidget);
      expect(find.text('Outside the delivery area.'), findsNothing);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(
        find.text('Medium • Classic crust • Extra cheese'),
        findsOneWidget,
      );
      expect(find.text('Classic Burger'), findsOneWidget);
      expect(
        find
            .text('3')
            .evaluate()
            .where(
              (element) =>
                  element.findAncestorWidgetOfExactType<CartStepper>() == null,
            ),
        hasLength(1),
      );
    },
  );
}

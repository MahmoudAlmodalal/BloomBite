import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/commerce/checkout_quote_screen.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/features/orders/live_receipt_screen.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

import 'address_book_test.dart' show home;
import 'checkout_quote_test.dart' show quote, reply;
import 'identity_test.dart' show account;

AccountData orderJson({
  String id = '11111111-1111-4111-8111-111111111111',
  String reference = 'BB-A1B2C3D4',
  String paymentMethod = 'cash_on_delivery',
  String orderStatus = 'awaiting_acceptance',
  String deliveryStatus = 'pending',
  String paymentStatus = 'cash_due',
  String notes = 'Ring bell twice',
  bool replayed = false,
}) => {
  'id': id,
  'reference': reference,
  'customer_id': 1,
  'restaurant_id': 'samboro',
  'restaurant_name': {'en': 'Samboro Ramen', 'ar': 'سامبورو رامن'},
  'restaurant_slug': 'samboro-ramen',
  'payment_method': paymentMethod,
  'order_status': orderStatus,
  'delivery_status': deliveryStatus,
  'payment_status': paymentStatus,
  'notes': notes,
  'lines': [
    {
      'restaurant_id': 'samboro',
      'restaurant_slug': 'samboro-ramen',
      'item_id': 'item-1',
      'name': {'en': 'Chicken Ramen', 'ar': 'رامن الدجاج'},
      'choice_names': [
        {'en': 'Egg', 'ar': 'بيض'},
      ],
      'quantity': 2,
      'amount': '102.50',
      'currency': 'ILS',
    },
  ],
  'destination': {
    'address_id': 7,
    'name': 'Home',
    'address': '12 Sea Street',
    'instructions': 'Blue gate',
    'latitude': '31.500000',
    'longitude': '34.460000',
  },
  'fulfillment_mode': 'merchant',
  'subtotal': '102.50',
  'fee': '5.00',
  'discount': '0.00',
  'total': '107.50',
  'minimum_subtotal': '30.00',
  'currency': 'ILS',
  'prep_time_minutes': null,
  'decline_reason': '',
  'cancellation_reason': '',
  'cancellation_requested_at': null,
  'cancellation_request_reason': '',
  'acceptance_deadline_at': DateTime.now()
      .toUtc()
      .add(const Duration(minutes: 10))
      .toIso8601String(),
  'created_at': DateTime.now().toUtc().toIso8601String(),
  'updated_at': DateTime.now().toUtc().toIso8601String(),
  'timeline': const [],
  'replayed': replayed,
};

Future<void> openReviewedCheckout(
  WidgetTester tester,
  Future<http.Response> Function(http.Request) onOrder, {
  Locale locale = const Locale('en'),
  List<String> methods = const ['cash_on_delivery'],
  String? applePayRoute,
  void Function(AccountData)? onReview,
  AccountData? savedMethods,
}) async {
  final session = CustomerSession(
    client: MockClient((request) async {
      if (request.url.path.endsWith('/native-login')) {
        return reply({...account, 'token': 'device'});
      }
      if (request.url.path.endsWith('/addresses')) {
        return reply({'addresses': [home]});
      }
      if (request.url.path.endsWith('/account/quote/review')) {
        onReview?.call(jsonDecode(request.body) as AccountData);
        return reply({
          ...quote(quoteId: 'reviewed-q1', reviewed: true),
          'payment_methods': methods,
          'apple_pay_route': applePayRoute,
        });
      }
      if (request.url.path.endsWith('/account/quote')) {
        return reply(quote(quoteId: 'reviewed-q1', reviewed: false));
      }
      if (savedMethods != null && request.url.path.endsWith('/account/payment-methods')) {
        return reply(savedMethods);
      }
      if (request.url.path.endsWith('/account/orders')) {
        return onOrder(request);
      }
      return reply({'error': 'not_found'}, 404);
    }),
  );
  addTearDown(session.dispose);
  await session.login('ada@example.org', 'pass');
  await tester.pumpWidget(
    MaterialApp(
      locale: locale,
      supportedLocales: const [Locale('ar'), Locale('en')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: CheckoutQuoteScreen(
        session: session,
        restaurantId: 'samboro',
        revision: 3,
      ),
    ),
  );
  await tester.pumpAndSettle();

  final reviewBtn = find.widgetWithText(
    FilledButton,
    locale.languageCode == 'ar' ? 'مراجعة عرض السعر' : 'Review quote',
  );
  await tester.ensureVisible(reviewBtn);
  await tester.tap(reviewBtn);
  await tester.pumpAndSettle();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  for (final reuse in [false, true]) {
    testWidgets('hosted checkout sends only consent or masked selection (reuse=$reuse)', (tester) async {
      AccountData? submitted;
      await openReviewedCheckout(
        tester,
        (request) async {
          submitted = jsonDecode(request.body) as AccountData;
          return reply({
            ...orderJson(paymentMethod: 'electronic', orderStatus: 'awaiting_payment', paymentStatus: 'pending_payment'),
            'payment_url': '/api/v1/payments/simulator/11111111-1111-4111-8111-111111111111',
          }, 201);
        },
        methods: const ['electronic'],
        savedMethods: {
          'supported': true,
          'methods': [
            if (reuse) {'id': 'saved-id', 'masked_reference': '•••• 4242'},
          ],
        },
      );
      final option = find.text(reuse ? '•••• 4242' : 'Save this payment method');
      await tester.ensureVisible(option);
      await tester.tap(option);
      await tester.pumpAndSettle();
      final place = find.widgetWithText(OutlinedButton, 'Place order');
      await tester.ensureVisible(place);
      await tester.tap(place);
      await tester.pumpAndSettle();
      expect(submitted!['save_method'], reuse ? null : true);
      expect(submitted!['saved_method_id'], reuse ? 'saved-id' : null);
      expect(submitted.toString(), isNot(contains('4242')));
      expect(find.text('Continue payment'), findsOneWidget);
    });
  }

  testWidgets('placing COD order sends notes + stable key and shows live receipt', (tester) async {
    final orderRequests = <AccountData>[];
    await openReviewedCheckout(tester, (request) async {
      final body = jsonDecode(request.body) as AccountData;
      orderRequests.add(body);
      return reply(orderJson(notes: body['notes'] as String? ?? ''), 201);
    });

    expect(find.text('Cash on delivery'), findsOneWidget);
    expect(find.textContaining('Electronic'), findsNothing);
    expect(find.text('Apple Pay'), findsNothing);
    final notesField = find.byKey(const ValueKey('order-notes-field'));
    await tester.ensureVisible(notesField);
    await tester.enterText(notesField, 'Ring bell twice');

    final placeBtn = find.widgetWithText(OutlinedButton, 'Place order');
    await tester.ensureVisible(placeBtn);
    await tester.tap(placeBtn);
    await tester.pumpAndSettle();

    expect(orderRequests.length, 1);
    expect(orderRequests.single['quote_id'], 'reviewed-q1');
    expect(orderRequests.single['payment_method'], 'cash_on_delivery');
    expect(orderRequests.single['notes'], 'Ring bell twice');
    final key = orderRequests.single['submission_key'] as String;
    expect(RegExp(r'^[a-zA-Z0-9_.:-]{1,128}$').hasMatch(key), isTrue);

    expect(find.byType(LiveReceiptScreen), findsOneWidget);
    expect(find.text('BB-A1B2C3D4'), findsOneWidget);
    expect(find.text('Samboro Ramen'), findsOneWidget);
    expect(find.text('2 × Chicken Ramen'), findsOneWidget);
    expect(find.text('Egg'), findsOneWidget);
    expect(find.text('Ring bell twice'), findsOneWidget);
    expect(find.text('107.50 ILS'), findsOneWidget);
    expect(find.text('Cash due on delivery'), findsOneWidget);
    expect(find.text('Awaiting restaurant acceptance'), findsOneWidget);
    expect(find.text('Delivery pending'), findsOneWidget);
  });

  testWidgets('mixed checkout hides unsupported Apple Pay and submits electronic', (tester) async {
    AccountData? review;
    AccountData? order;
    await openReviewedCheckout(
      tester,
      (request) async {
        order = jsonDecode(request.body) as AccountData;
        return reply({'error': 'payment_unavailable'}, 409);
      },
      methods: const ['cash_on_delivery', 'electronic', 'apple_pay'],
      applePayRoute: 'ios',
      onReview: (body) => review = body,
    );
    expect(review!.containsKey('apple_pay_route'), isFalse);
    expect(find.text('Apple Pay'), findsNothing);
    expect(find.text('Cash on delivery'), findsOneWidget);
    final electronic = find.text('Electronic (awaiting payment)');
    await tester.ensureVisible(electronic);
    await tester.tap(electronic);
    await tester.pumpAndSettle();
    final place = find.widgetWithText(OutlinedButton, 'Place order');
    await tester.ensureVisible(place);
    await tester.tap(place);
    await tester.pumpAndSettle();
    expect(order!['payment_method'], 'electronic');
    expect(find.textContaining('Payment method unavailable'), findsOneWidget);
    expect(find.text('Review quote'), findsOneWidget);
    expect(tester.widget<OutlinedButton>(place).onPressed, isNull);
  });

  testWidgets('empty methods disable placement and leave refresh available', (tester) async {
    await openReviewedCheckout(
      tester,
      (_) async => fail('No order should be submitted'),
      methods: const [],
    );
    expect(find.text('Cash on delivery'), findsNothing);
    expect(find.textContaining('Electronic'), findsNothing);
    expect(find.text('Apple Pay'), findsNothing);
    expect(find.textContaining('No payment methods available'), findsOneWidget);
    final place = find.widgetWithText(OutlinedButton, 'Place order');
    final refresh = find.widgetWithText(OutlinedButton, 'Refresh quote');
    expect(tester.widget<OutlinedButton>(place).onPressed, isNull);
    expect(tester.widget<OutlinedButton>(refresh).onPressed, isNotNull);
  });

  for (final (route, supported) in [
    ('ios', true),
    ('web', true),
    ('ios', false),
  ]) {
    testWidgets(
      'iOS checks Apple Pay route ($route) and device support ($supported)',
      (tester) async {
        tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          const MethodChannel('bloombite/payments'),
          (call) async => call.method == 'canMakePayments' && supported,
        );
        AccountData? review;
        AccountData? order;
        await openReviewedCheckout(
          tester,
          (request) async {
            order = jsonDecode(request.body) as AccountData;
            return reply(orderJson(
              paymentMethod: 'apple_pay',
              orderStatus: 'awaiting_payment',
              paymentStatus: 'pending_payment',
            ), 201);
          },
          methods: const ['electronic', 'apple_pay'],
          applePayRoute: route,
          onReview: (body) => review = body,
        );
        expect(review!['apple_pay_route'], supported ? 'ios' : null);
        expect(find.text('Cash on delivery'), findsNothing);
        final electronic = find.widgetWithText(ChoiceChip, 'Electronic (awaiting payment)');
        expect(tester.widget<ChoiceChip>(electronic).selected, isTrue);
        final applePay = find.text('Apple Pay');
        if (!supported || route != 'ios') {
          expect(applePay, findsNothing);
          return;
        }
        await tester.ensureVisible(applePay);
        await tester.tap(applePay);
        await tester.pumpAndSettle();
        final place = find.widgetWithText(OutlinedButton, 'Place order');
        await tester.ensureVisible(place);
        await tester.tap(place);
        await tester.pumpAndSettle();
        expect(order!['payment_method'], 'apple_pay');
        expect(find.text('Payment pending'), findsOneWidget);
      },
      variant: TargetPlatformVariant.only(TargetPlatform.iOS),
    );
  }

  testWidgets('timeout failure keeps exact same submission_key on retry', (tester) async {
    final keys = <String>[];
    var attempts = 0;
    await openReviewedCheckout(tester, (request) async {
      final body = jsonDecode(request.body) as AccountData;
      keys.add(body['submission_key'] as String);
      attempts += 1;
      if (attempts == 1) {
        throw TimeoutException('network down');
      }
      return reply(orderJson(replayed: true), 200);
    });

    final placeBtn = find.widgetWithText(OutlinedButton, 'Place order');
    await tester.ensureVisible(placeBtn);
    await tester.tap(placeBtn);
    await tester.pumpAndSettle();

    expect(find.byType(LiveReceiptScreen), findsNothing);
    expect(find.textContaining('retry'), findsWidgets);

    await tester.ensureVisible(placeBtn);
    await tester.tap(placeBtn);
    await tester.pumpAndSettle();

    expect(keys.length, 2);
    expect(keys[0], keys[1]);
    expect(find.byType(LiveReceiptScreen), findsOneWidget);
    expect(find.text('BB-A1B2C3D4'), findsOneWidget);
  });

  testWidgets('stale rejection displays error and stays on checkout', (tester) async {
    await openReviewedCheckout(tester, (request) async {
      return reply(
        {
          'error': 'quote_stale',
          'reasons': ['restaurant_unavailable'],
        },
        409,
      );
    });

    final placeBtn = find.widgetWithText(OutlinedButton, 'Place order');
    await tester.ensureVisible(placeBtn);
    await tester.tap(placeBtn);
    await tester.pumpAndSettle();

    expect(find.byType(LiveReceiptScreen), findsNothing);
    expect(find.textContaining('unavailable'), findsWidgets);
    expect(find.byType(CheckoutQuoteScreen), findsOneWidget);
  });
}

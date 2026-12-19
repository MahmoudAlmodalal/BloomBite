import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/commerce/checkout_quote_screen.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

import 'address_book_test.dart' show home;
import 'identity_test.dart' show account;

http.Response reply(Object body, [int status = 200]) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  status,
  headers: const {'content-type': 'application/json; charset=utf-8'},
);

const work = {
  'name': 'Work',
  'address': '5 Palm Street',
  'instructions': 'Reception',
  'latitude': '31.520000',
  'longitude': '34.450000',
  'id': 9,
  'revision': 2,
  'is_default': false,
};

AccountData quote({
  String quoteId = 'signed',
  int addressId = 7,
  int addressRevision = 1,
  String mode = 'platform',
  String subtotal = '102.50',
  String fee = '5.00',
  String discount = '0.00',
  String total = '107.50',
  String minimumSubtotal = '0.00',
  String shortfall = '0.00',
  bool changed = false,
  List<String> reasons = const [],
  bool reviewed = false,
  DateTime? expiresAt,
}) => {
  'quote_id': quoteId,
  'expires_at': (expiresAt ?? DateTime.now().toUtc().add(const Duration(minutes: 5)))
      .toIso8601String(),
  'revision': 3,
  'address_id': addressId,
  'address_revision': addressRevision,
  'mode': mode,
  'lines': [
    {
      'restaurant_id': 'samboro',
      'name': {'en': 'Chicken Ramen', 'ar': 'رامن الدجاج'},
      'choice_names': [{'en': 'Egg', 'ar': 'بيض'}],
      'quantity': 2,
      'amount': subtotal,
    },
  ],
  'currency': 'ILS',
  'subtotal': subtotal,
  'fee': fee,
  'discount': discount,
  'total': total,
  'minimum_subtotal': minimumSubtotal,
  'shortfall': shortfall,
  'changed': changed,
  'reasons': reasons,
  'reviewed': reviewed,
  if (reviewed) 'payment_methods': ['cash_on_delivery'],
};

Future<void> openCheckout(
  WidgetTester tester,
  Future<http.Response> Function(http.Request) serve, {
  List<AccountData>? addresses,
  Locale locale = const Locale('en'),
}) async {
  final session = CustomerSession(client: MockClient((request) async {
    if (request.url.path.endsWith('/native-login')) return reply({...account, 'token':'device'});
    if (request.url.path.endsWith('/addresses')) return reply({'addresses': addresses ?? [home]});
    return serve(request);
  }));
  addTearDown(session.dispose);
  await session.login('ada@example.org','pass');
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
}

void main(){
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets('only references are sent and the quote shows the itemized server total', (tester) async {
    final requests = <http.Request>[];
    await openCheckout(tester,(request) async {
      requests.add(request);
      return reply(quote());
    });
    expect(requests.single.url.path,'/api/v1/account/quote');
    expect(jsonDecode(requests.single.body),{'revision':3,'address_id':7,'address_revision':1});
    for (final label in ['2 × Chicken Ramen','Egg','Subtotal','Delivery fee','5.00 ILS','Discount','0.00 ILS','Total','107.50 ILS','Platform delivery']) {
      expect(find.text(label), findsOneWidget);
    }
    expect(find.text('102.50 ILS'), findsNWidgets(2));
    expect(tester.widget<Text>(find.text('107.50 ILS')).textDirection, TextDirection.ltr);
    expect(tester.widget<Text>(find.text('5.00 ILS')).textDirection, TextDirection.ltr);
    expect(tester.widget<Text>(find.text('0.00 ILS')).textDirection, TextDirection.ltr);
    expect(find.textContaining('Expires'),findsOneWidget);
  });

  testWidgets('minimum-order shortfall disables review and shows shortfall amount', (tester) async {
    await openCheckout(tester, (request) async {
      return reply(quote(
        subtotal: '30.00',
        total: '35.00',
        minimumSubtotal: '50.00',
        shortfall: '20.00',
      ));
    });
    expect(find.text('Minimum order not met'), findsOneWidget);
    expect(find.textContaining('20.00 ILS'), findsOneWidget);
    expect(find.textContaining('50.00 ILS'), findsOneWidget);

    final reviewButton = tester.widget<FilledButton>(
      find.widgetWithText(FilledButton, 'Review quote'),
    );
    expect(reviewButton.onPressed, isNull);
    final placeOrderButton = tester.widget<OutlinedButton>(
      find.widgetWithText(OutlinedButton, 'Place order'),
    );
    expect(placeOrderButton.onPressed, isNull);
  });

  testWidgets('unsupported destination shows a clear explanation and keeps retry available', (tester) async {
    await openCheckout(tester, (request) async {
      return reply({'error': 'unsupported_destination', 'reasons': ['coverage_changed']}, 409);
    });
    expect(find.text('Unsupported destination'), findsOneWidget);
    expect(find.textContaining('outside the delivery area'), findsOneWidget);
    expect(find.textContaining('Coverage lost or changed.'), findsOneWidget);
    expect(find.widgetWithText(OutlinedButton, 'Retry'), findsOneWidget);
    final reviewButton = tester.widget<FilledButton>(
      find.widgetWithText(FilledButton, 'Review quote'),
    );
    expect(reviewButton.onPressed, isNull);
  });

  testWidgets('changing destination requests a fresh quote with new address reference', (tester) async {
    final requests = <AccountData>[];
    await openCheckout(
      tester,
      (request) async {
        final body = jsonDecode(request.body) as AccountData;
        requests.add(body);
        if (body['address_id'] == 9) {
          return reply(quote(
            quoteId: 'quote-work',
            addressId: 9,
            addressRevision: 2,
            mode: 'merchant',
            fee: '12.00',
            total: '114.50',
          ));
        }
        return reply(quote(quoteId: 'quote-home'));
      },
      addresses: [home, work],
    );

    expect(find.text('Platform delivery'), findsOneWidget);
    await tester.tap(find.text('Work'));
    await tester.pumpAndSettle();

    expect(requests.length, 2);
    expect(requests[0], {'revision': 3, 'address_id': 7, 'address_revision': 1});
    expect(requests[1], {
      'revision': 3,
      'address_id': 9,
      'address_revision': 2,
      'previous_quote_id': 'quote-home',
    });
    expect(find.text('Merchant delivery'), findsOneWidget);
    expect(find.text('Delivery fee'), findsOneWidget);
    expect(find.text('12.00 ILS'), findsOneWidget);
    expect(find.text('Total'), findsOneWidget);
    expect(find.text('114.50 ILS'), findsOneWidget);
  });

  testWidgets('expired quote rejection shows reason and allows refresh', (tester) async {
    var quoteCalls = 0;
    await openCheckout(tester, (request) async {
      if (request.url.path.endsWith('/account/quote/review')) {
        return reply({'error': 'quote_expired', 'reasons': ['expired']}, 409);
      }
      quoteCalls += 1;
      return reply(quote(quoteId: 'quote-$quoteCalls'));
    });

    final reviewBtn = find.widgetWithText(FilledButton, 'Review quote');
    await tester.ensureVisible(reviewBtn);
    await tester.tap(reviewBtn);
    await tester.pumpAndSettle();

    expect(find.text('Quote expired'), findsOneWidget);
    expect(find.textContaining('Quote expired.'), findsOneWidget);

    final retryBtn = find.widgetWithText(OutlinedButton, 'Retry');
    await tester.ensureVisible(retryBtn);
    await tester.tap(retryBtn);
    await tester.pumpAndSettle();

    expect(quoteCalls, 2);
    expect(find.text('Quote expired'), findsNothing);
    expect(
      tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Review quote')).onPressed,
      isNotNull,
    );
  });

  testWidgets('stale quote shows reasons, renders replacement unreviewed, and succeeds on explicit review', (tester) async {
    var reviewCalls = 0;
    final reviewedIds = <String>[];
    await openCheckout(tester, (request) async {
      if (request.url.path.endsWith('/account/quote/review')) {
        reviewCalls += 1;
        final body = jsonDecode(request.body) as AccountData;
        reviewedIds.add(body['quote_id'] as String);
        if (reviewCalls == 1) {
          return reply({
            'error': 'quote_stale',
            'reasons': ['price_changed', 'stock_changed', 'coverage_changed', 'cart_changed'],
            'replacement': quote(
              quoteId: 'replacement-quote',
              fee: '8.00',
              total: '110.50',
              changed: true,
              reasons: ['price_changed', 'stock_changed', 'coverage_changed', 'cart_changed'],
              reviewed: false,
            ),
          }, 409);
        }
        return reply(quote(
          quoteId: 'replacement-quote',
          fee: '8.00',
          total: '110.50',
          reviewed: true,
        ));
      }
      return reply(quote(quoteId: 'initial-quote'));
    });

    final reviewBtn = find.widgetWithText(FilledButton, 'Review quote');
    await tester.ensureVisible(reviewBtn);
    await tester.tap(reviewBtn);
    await tester.pumpAndSettle();

    expect(find.text('Quote updated'), findsOneWidget);
    expect(find.textContaining('Price changed.'), findsOneWidget);
    expect(find.textContaining('Stock changed.'), findsOneWidget);
    expect(find.textContaining('Coverage lost or changed.'), findsOneWidget);
    expect(find.textContaining('Cart changed.'), findsOneWidget);
    expect(find.text('110.50 ILS'), findsOneWidget);
    expect(find.text('Quote reviewed'), findsNothing);
    expect(
      tester.widget<OutlinedButton>(find.widgetWithText(OutlinedButton, 'Place order')).onPressed,
      isNull,
    );

    await tester.ensureVisible(reviewBtn);
    await tester.tap(reviewBtn);
    await tester.pumpAndSettle();

    expect(reviewedIds, ['initial-quote', 'replacement-quote']);
    expect(find.text('Quote reviewed'), findsOneWidget);
    expect(
      tester.widget<OutlinedButton>(find.widgetWithText(OutlinedButton, 'Place order')).onPressed,
      isNotNull,
    );
  });

  testWidgets('network error preserves address selection and allows safe retry', (tester) async {
    var attempts = 0;
    final requestedAddresses = <int>[];
    await openCheckout(
      tester,
      (request) async {
        final body = jsonDecode(request.body) as AccountData;
        requestedAddresses.add(body['address_id'] as int);
        attempts += 1;
        if (attempts == 2) {
          throw TimeoutException('offline');
        }
        if (body['address_id'] == 9) {
          return reply(quote(quoteId: 'work-quote', addressId: 9, addressRevision: 2));
        }
        return reply(quote(quoteId: 'home-quote'));
      },
      addresses: [home, work],
    );

    await tester.tap(find.text('Work'));
    await tester.pumpAndSettle();

    expect(find.text('Connection error'), findsOneWidget);
    expect(find.text('5 Palm Street'), findsOneWidget);

    final retryBtn = find.widgetWithText(OutlinedButton, 'Retry');
    await tester.ensureVisible(retryBtn);
    await tester.tap(retryBtn);
    await tester.pumpAndSettle();

    expect(requestedAddresses, [7, 9, 9]);
    expect(find.text('Connection error'), findsNothing);
    expect(find.text('107.50 ILS'), findsOneWidget);
  });

  testWidgets('stale_cart preserves prior quote, reloads account/cart revision, and recovers', (tester) async {
    final quoteRevisions = <int>[];
    var cartCalls = 0;
    await openCheckout(
      tester,
      (request) async {
        if (request.url.path.endsWith('/account/cart')) {
          cartCalls += 1;
          return reply({'revision': 5, 'lines': []});
        }
        final body = jsonDecode(request.body) as AccountData;
        final rev = body['revision'] as int;
        quoteRevisions.add(rev);
        if (rev == 3 && quoteRevisions.length == 2) {
          return reply({'error': 'stale_cart'}, 409);
        }
        if (rev == 5) {
          return reply(quote(quoteId: 'fresh-quote', total: '120.00'));
        }
        return reply(quote(quoteId: 'initial-quote', total: '107.50'));
      },
      addresses: [home, work],
    );

    expect(find.text('107.50 ILS'), findsOneWidget);

    await tester.tap(find.text('Work'));
    await tester.pumpAndSettle();

    expect(find.text('Cart changed'), findsOneWidget);
    // Prior quote is retained on stale_cart (not wiped to null).
    expect(find.text('107.50 ILS'), findsOneWidget);

    final retryBtn = find.widgetWithText(OutlinedButton, 'Retry');
    await tester.ensureVisible(retryBtn);
    await tester.tap(retryBtn);
    await tester.pumpAndSettle();

    expect(cartCalls, 1);
    expect(quoteRevisions, [3, 3, 5]);
    expect(find.text('Cart changed'), findsNothing);
    expect(find.text('120.00 ILS'), findsOneWidget);
  });

  testWidgets('client-side expiry disables Review quote, shows notice, and allows Refresh quote', (tester) async {
    var quoteCalls = 0;
    await openCheckout(tester, (request) async {
      quoteCalls += 1;
      if (quoteCalls == 1) {
        return reply(quote(
          quoteId: 'short-lived',
          expiresAt: DateTime.now().toUtc().add(const Duration(seconds: 2)),
        ));
      }
      return reply(quote(quoteId: 'renewed-quote', total: '109.00'));
    });

    expect(
      tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Review quote')).onPressed,
      isNotNull,
    );

    await tester.pump(const Duration(seconds: 3));
    await tester.pumpAndSettle();

    expect(find.text('Quote expired'), findsOneWidget);
    expect(find.text('Quote expired. Refresh to see the latest total.'), findsOneWidget);
    expect(
      tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Review quote')).onPressed,
      isNull,
    );

    final refreshBtn = find.widgetWithText(OutlinedButton, 'Refresh quote');
    await tester.ensureVisible(refreshBtn);
    await tester.tap(refreshBtn);
    await tester.pumpAndSettle();

    expect(quoteCalls, 2);
    expect(find.text('Quote expired'), findsNothing);
    expect(find.text('109.00 ILS'), findsOneWidget);
    expect(
      tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Review quote')).onPressed,
      isNotNull,
    );
  });

  testWidgets('renders options_changed, fee_changed, and mode_changed reason labels', (tester) async {
    await openCheckout(tester, (request) async {
      return reply(quote(
        changed: true,
        reasons: ['options_changed', 'fee_changed', 'mode_changed'],
      ));
    });

    expect(find.text('Quote updated'), findsOneWidget);
    expect(find.text('• Options changed.'), findsOneWidget);
    expect(find.text('• Delivery fee changed.'), findsOneWidget);
    expect(find.text('• Delivery mode changed.'), findsOneWidget);
  });

  testWidgets('Arabic RTL renders localized quote labels with LTR amounts', (tester) async {
    await openCheckout(
      tester,
      (request) async => reply(quote()),
      locale: const Locale('ar'),
    );

    expect(find.text('عرض السعر'), findsOneWidget);
    expect(find.text('2 × رامن الدجاج'), findsOneWidget);
    expect(find.text('بيض'), findsOneWidget);
    expect(find.text('التوصيل عبر المنصة'), findsOneWidget);
    expect(find.text('المجموع الفرعي'), findsOneWidget);
    expect(find.text('رسوم التوصيل'), findsOneWidget);
    expect(find.text('الخصم'), findsOneWidget);
    expect(find.text('الإجمالي'), findsOneWidget);
    for (final amount in ['5.00 ILS', '0.00 ILS', '107.50 ILS']) {
      expect(tester.widget<Text>(find.text(amount)).textDirection, TextDirection.ltr);
    }
    for (final widget in tester.widgetList<Text>(find.text('102.50 ILS'))) {
      expect(widget.textDirection, TextDirection.ltr);
    }
  });
}

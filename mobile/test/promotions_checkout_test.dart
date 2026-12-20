import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'checkout_quote_test.dart' show openCheckout, quote, reply;

Future<void> _tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets('apply sends coupon_code and remove omits coupon_code', (tester) async {
    final payloads = <Map<String, dynamic>>[];
    await openCheckout(tester, (request) async {
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      payloads.add(body);
      if (body['coupon_code'] == 'SAVE10') {
        return reply({
          ...quote(discount: '10.00', total: '97.50'),
          'coupon_code': 'SAVE10',
        });
      }
      return reply(quote(discount: '0.00', total: '107.50'));
    });

    expect(payloads.single.containsKey('coupon_code'), isFalse);
    expect(find.text('0.00 ILS'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('coupon-code-field')), ' SAVE10 ');
    await _tap(tester, find.byKey(const ValueKey('coupon-apply-button')));

    expect(payloads.last['coupon_code'], 'SAVE10');
    expect(find.text('SAVE10'), findsWidgets);
    expect(find.text('10.00 ILS'), findsOneWidget);
    expect(find.text('97.50 ILS'), findsOneWidget);

    await _tap(tester, find.byKey(const ValueKey('coupon-remove-button')));

    expect(payloads.last.containsKey('coupon_code'), isFalse);
    expect(find.text('0.00 ILS'), findsOneWidget);
    expect(find.text('107.50 ILS'), findsOneWidget);
  });

  testWidgets('shows localized coupon_error reasons for all ineligibility codes', (tester) async {
    final expectations = <String, String>{
      'invalid': 'This coupon code is not valid.',
      'minimum': 'Your order is below the minimum spend for this coupon.',
      'currency': 'This coupon currency does not match your order.',
      'target': 'This coupon does not apply to the items or restaurant in your cart.',
      'time': 'This coupon has expired or is not active yet.',
      'usage': 'This coupon has reached its usage limit.',
      'disabled': 'This coupon is currently unavailable.',
    };

    for (final entry in expectations.entries) {
      await openCheckout(tester, (request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        if (body.containsKey('coupon_code')) {
          return reply({
            ...quote(),
            'coupon_code': 'BAD',
            'coupon_error': entry.key,
          });
        }
        return reply(quote());
      });

      await tester.enterText(find.byKey(const ValueKey('coupon-code-field')), 'BAD');
      await _tap(tester, find.byKey(const ValueKey('coupon-apply-button')));
      expect(find.text(entry.value), findsOneWidget, reason: 'Failed for ${entry.key}');
    }
  });

  testWidgets('review 409 promotion_changed swaps to unreviewed replacement quote', (tester) async {
    await openCheckout(tester, (request) async {
      if (request.url.path.endsWith('/quote/review')) {
        return reply({
          'error': 'quote_stale',
          'reasons': ['promotion_changed'],
          'replacement': {
            ...quote(quoteId: 'replacement-1', discount: '0.00', total: '107.50'),
            'coupon_code': 'SAVE10',
            'coupon_error': 'time',
          },
        }, 409);
      }
      return reply({
        ...quote(quoteId: 'first-1', discount: '10.00', total: '97.50'),
        'coupon_code': 'SAVE10',
      });
    });

    await _tap(tester, find.text('Review quote'));

    expect(find.textContaining('Promotion changed or expired.'), findsOneWidget);
    expect(find.text('This coupon has expired or is not active yet.'), findsOneWidget);
    expect(find.text('107.50 ILS'), findsOneWidget);
    final placeBtn = tester.widget<OutlinedButton>(
      find.widgetWithText(OutlinedButton, 'Place order'),
    );
    expect(placeBtn.onPressed, isNull);
  });

  testWidgets('placeOrder 409 promotion_changed swaps to unreviewed replacement quote', (tester) async {
    await openCheckout(tester, (request) async {
      if (request.url.path.endsWith('/quote/review')) {
        return reply({
          ...quote(quoteId: 'first-2', discount: '10.00', total: '97.50', reviewed: true),
          'coupon_code': 'SAVE10',
        });
      }
      if (request.url.path.endsWith('/account/orders')) {
        return reply({
          'error': 'quote_stale',
          'reasons': ['promotion_changed'],
          'replacement': {
            ...quote(quoteId: 'replacement-2', discount: '0.00', total: '107.50'),
            'coupon_code': 'SAVE10',
            'coupon_error': 'disabled',
          },
        }, 409);
      }
      return reply({
        ...quote(quoteId: 'first-2', discount: '10.00', total: '97.50'),
        'coupon_code': 'SAVE10',
      });
    });

    await _tap(tester, find.text('Review quote'));
    await _tap(tester, find.text('Place order'));

    expect(find.textContaining('Promotion changed or expired.'), findsOneWidget);
    expect(find.text('This coupon is currently unavailable.'), findsOneWidget);
    expect(find.text('107.50 ILS'), findsOneWidget);
    expect(find.text('Review quote'), findsOneWidget);
    final placeBtn = tester.widget<OutlinedButton>(
      find.widgetWithText(OutlinedButton, 'Place order'),
    );
    expect(placeBtn.onPressed, isNull);
  });
}

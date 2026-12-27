import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/identity/customer_screen.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/features/orders/live_order_detail_screen.dart';
import 'package:bloombite/features/orders/live_orders.dart';
import 'package:bloombite/features/orders/live_orders_screen.dart';
import 'package:bloombite/features/orders/live_receipt_screen.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';

import 'checkout_quote_test.dart' show reply;
import 'live_orders_test.dart' show signedInSession, wrap;
import 'identity_test.dart' show account;
import 'order_placement_test.dart' show orderJson;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  test('a hosted attempt must use a complete UUID on the API origin', () {
    final session = CustomerSession(origin: 'https://api.example');
    addTearDown(session.dispose);
    const base = '/api/v1/payments/simulator/';
    const path = '${base}11111111-1111-4111-8111-111111111111';
    expect(session.paymentUri(path).toString(), 'https://api.example$path');
    for (final invalid in [
      '${base}111111111111111111111111111111111111',
      'https://other.example$path',
      '$path?next=https://other.example',
      '$path#fragment',
      '$path/',
    ]) {
      expect(
        () => session.paymentUri(invalid),
        throwsA(isA<AccountError>().having(
          (error) => error.code,
          'code',
          'invalid_payment_url',
        )),
      );
    }
  });

  for (final (kind, status, expected) in [
    ('electronic', 'pending', 'Electronic refund · Pending · 10.00 ILS'),
    (
      'electronic',
      'partial',
      'Electronic refund · Partially refunded · 10.00 ILS',
    ),
    ('electronic', 'completed', 'Electronic refund · Completed · 10.00 ILS'),
    ('cash', 'failed', 'Cash reimbursement · Failed · 10.00 ILS'),
  ]) {
    testWidgets('receipt and order history show $kind $status on reopen', (
      tester,
    ) async {
      final data = {
        ...orderJson(
          orderStatus: status == 'pending' ? 'rejected' : 'delivered',
          paymentMethod: kind == 'cash' ? 'cash_on_delivery' : 'electronic',
          paymentStatus: 'paid',
        ),
        'returns': [
          {
            'kind': kind,
            'status': status,
            'amount': '10.00',
            'currency': 'ILS',
            'evidence': 'staff only',
          },
        ],
      };
      final session = await signedInSession(
        (request) async => request.url.path.endsWith('/orders')
            ? reply({
                'orders': [data],
              })
            : reply(data),
      );
      addTearDown(session.dispose);
      await tester.pumpWidget(
        wrap(
          LiveReceiptScreen(order: LiveOrder.fromJson(data), session: session),
        ),
      );
      expect(find.text(expected), findsOneWidget);
      await tester.pumpWidget(wrap(LiveOrdersScreen(session: session)));
      await tester.pumpAndSettle();
      expect(find.text(expected), findsOneWidget);
      await tester.tap(find.text('BB-A1B2C3D4'));
      await tester.pumpAndSettle();
      expect(find.text(expected), findsOneWidget);
      expect(find.textContaining('staff only'), findsNothing);
      expect(
        find.textContaining('Contact support'),
        status == 'failed' ? findsOneWidget : findsNothing,
      );
    });
  }

  testWidgets('customer account removes a masked choice', (tester) async {
    var removed = false;
    final session = await signedInSession((request) async {
      if (request.url.path.endsWith('/auth/session')) return reply(account);
      if (request.method == 'DELETE') {
        expect(request.url.path, '/api/v1/account/payment-methods/saved-id');
        removed = true;
        return http.Response('', 204);
      }
      return reply({
        'supported': true,
        'methods': [
          if (!removed) {'id': 'saved-id', 'masked_reference': '•••• 4242'},
        ],
      });
    });
    addTearDown(session.dispose);
    await tester.pumpWidget(wrap(CustomerScreen(session: session)));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Payment methods'));
    await tester.tap(find.text('Payment methods'));
    await tester.pumpAndSettle();
    expect(find.text('•••• 4242'), findsOneWidget);
    await tester.tap(find.text('Remove'));
    await tester.pumpAndSettle();
    expect(removed, isTrue);
    expect(find.text('•••• 4242'), findsNothing);
    expect(find.text('No saved methods'), findsOneWidget);
  });

  testWidgets('decline permits one same-order cash switch after timeout', (
    tester,
  ) async {
    var checks = 0;
    final retries = <String>[];
    final session = await signedInSession((request) async {
      final pending = orderJson(
        paymentMethod: 'electronic',
        orderStatus: 'awaiting_payment',
        paymentStatus: 'pending_payment',
      );
      if (request.method == 'GET') return reply(pending);
      final body = jsonDecode(request.body) as Map;
      if (body.isEmpty) {
        if (++checks == 1) throw TimeoutException('Unconfirmed');
        return reply({
          'order': {
            ...pending,
            'payment_status': 'failed',
            'payment_methods': ['cash_on_delivery'],
          },
        });
      }
      expect(body['payment_method'], 'cash_on_delivery');
      retries.add(body['submission_key'] as String);
      return reply({'order': orderJson()});
    });
    addTearDown(session.dispose);
    await tester.pumpWidget(
      wrap(
        LiveOrderDetailScreen(
          session: session,
          orderId: orderJson()['id'] as String,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Check payment'));
    await tester.pumpAndSettle();
    expect(find.text('Switch to cash'), findsNothing);
    await tester.tap(find.text('Check payment'));
    await tester.pumpAndSettle();
    expect(find.text('Payment failed'), findsOneWidget);
    await tester.tap(find.text('Switch to cash'));
    await tester.tap(find.text('Switch to cash'));
    await tester.pumpAndSettle();
    expect(retries.single, isNotEmpty);
    expect(find.text('Cash due on delivery'), findsOneWidget);
    expect(find.text('BB-A1B2C3D4'), findsOneWidget);
    expect(find.text('Switch to cash'), findsNothing);
  });

  testWidgets(
    'cancelled order can resolve a late capture without authorizing again',
    (tester) async {
      final session = await signedInSession((request) async {
        final pending = orderJson(
          paymentMethod: 'electronic',
          orderStatus: 'cancelled',
          paymentStatus: 'pending_payment',
        );
        if (request.method == 'GET') return reply(pending);
        expect(jsonDecode(request.body), isEmpty);
        return reply({
          'order': {
            ...pending,
            'payment_status': 'refunded',
            'returns': [
              {
                'kind': 'electronic',
                'amount': '10.00',
                'currency': 'ILS',
                'status': 'completed',
              },
            ],
          },
        });
      });
      addTearDown(session.dispose);
      await tester.pumpWidget(
        wrap(
          LiveOrderDetailScreen(
            session: session,
            orderId: orderJson()['id'] as String,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Continue payment'), findsNothing);
      await tester.tap(find.text('Check payment'));
      await tester.pumpAndSettle();
      expect(
        find.text('Electronic refund · Completed · 10.00 ILS'),
        findsOneWidget,
      );
    },
  );

  testWidgets('reopen an abandoned payment and verify delayed success', (
    tester,
  ) async {
    var checks = 0;
    String? launched;
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      const MethodChannel('plugins.flutter.io/url_launcher'),
      (call) async {
        launched = (call.arguments as Map)['url'] as String;
        return true;
      },
    );
    final session = await signedInSession((request) async {
      if (request.method == 'GET') {
        return reply({
          ...orderJson(
            paymentMethod: 'electronic',
            orderStatus: 'awaiting_payment',
            paymentStatus: 'pending_payment',
          ),
          'payment_url':
              '/api/v1/payments/simulator/11111111-1111-4111-8111-111111111111',
          'payment_methods': ['cash_on_delivery'],
        });
      }
      expect(
        request.url.path,
        '/api/v1/account/orders/11111111-1111-4111-8111-111111111111/payment',
      );
      expect(jsonDecode(request.body), isEmpty);
      checks++;
      return reply({
        'order': orderJson(paymentMethod: 'electronic', paymentStatus: 'paid'),
      });
    });
    addTearDown(session.dispose);
    await tester.pumpWidget(
      wrap(
        LiveOrderDetailScreen(
          session: session,
          orderId: orderJson()['id'] as String,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Continue payment'), findsOneWidget);
    expect(find.text('Reorder'), findsNothing);
    expect(find.widgetWithText(ElevatedButton, 'Cancel order'), findsOneWidget);
    expect(find.text('Switch to cash'), findsNothing);
    await tester.tap(find.text('Continue payment'));
    await tester.pumpAndSettle();
    expect(
      launched,
      'http://127.0.0.1:8000/api/v1/payments/simulator/11111111-1111-4111-8111-111111111111',
    );
    expect(find.text('Payment pending'), findsOneWidget);
    expect(checks, 0);
    await tester.tap(find.text('Check payment'));
    await tester.pumpAndSettle();
    expect(checks, 1);
    expect(find.text('Paid'), findsOneWidget);
    expect(find.text('BB-A1B2C3D4'), findsOneWidget);
    expect(find.text('Continue payment'), findsNothing);
  });
}

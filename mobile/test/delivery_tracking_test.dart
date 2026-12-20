import 'package:bloombite/main.dart';
import 'package:bloombite/features/orders/live_order_detail_screen.dart';
import 'package:http/http.dart' as http;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

import 'identity_test.dart' show account;
import 'checkout_quote_test.dart' show reply;
import 'live_orders_test.dart' show detailedOrderJson, signedInSession, wrap;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'only fresh assigned positions survive refresh until access is lost',
    (tester) async {
      var age = 55;
      var denied = false;
      final session = await signedInSession((_) async {
        if (denied) return reply({'error': 'order_not_found'}, 404);
        return reply({
          ...detailedOrderJson(
            orderStatus: 'out_for_delivery',
            deliveryStatus: 'picked_up',
          ),
          'driver_location': {
            'latitude': 31.52,
            'longitude': 34.47,
            'recorded_at': DateTime.now()
                .toUtc()
                .subtract(Duration(seconds: age))
                .toIso8601String(),
          },
        });
      });
      addTearDown(session.dispose);
      await tester.pumpWidget(
        wrap(
          LiveOrderDetailScreen(
            session: session,
            orderId: '11111111-1111-4111-8111-111111111111',
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('Driver location'), findsOneWidget);
      expect(find.textContaining('31.52'), findsOneWidget);
      await tester.pump(const Duration(seconds: 6));
      expect(find.textContaining('31.52'), findsNothing);
      expect(find.text('Out for delivery'), findsOneWidget);
      age = 80;
      await tester.tap(find.byTooltip('Refresh'));
      await tester.pumpAndSettle();
      expect(find.textContaining('31.52'), findsNothing);
      age = 1;
      await tester.tap(find.byTooltip('Refresh'));
      await tester.pumpAndSettle();
      expect(find.textContaining('31.52'), findsOneWidget);
      denied = true;
      await tester.pump(const Duration(seconds: 15));
      await tester.pumpAndSettle();
      expect(find.text('Order not found'), findsOneWidget);
      expect(find.textContaining('31.52'), findsNothing);
      expect(find.text('BB-A1B2C3D4'), findsNothing);
    },
  );

  for (final source in ['Orders', 'Notifications']) {
    testWidgets('$source opens the signed-in customer’s confirmed timeline', (
      tester,
    ) async {
      final order = detailedOrderJson();
      final session = await signedInSession((request) async {
        final path = request.url.path;
        if (path.endsWith('/account/orders')) {
          return reply({
            'orders': [order],
          });
        }
        if (path.endsWith('/account/orders/${order['id']}')) {
          return reply(order);
        }
        return reply(account);
      });
      await tester.pumpWidget(BloomBiteApp(english: true, session: session));
      await tester.pumpAndSettle();
      if (source == 'Orders') {
        await tester.tap(find.text('Orders'));
      } else {
        await tester.tap(find.bySemanticsLabel('Notifications'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Track my orders'));
      }
      await tester.pumpAndSettle();
      await tester.tap(find.text('BB-A1B2C3D4'));
      await tester.pumpAndSettle();
      expect(find.text('Timeline'), findsOneWidget);
      expect(find.text('Preparing'), findsWidgets);
      expect(find.text('Delivered'), findsNothing);
    });
  }

  testWidgets(
    'offline status recovers once and stops after confirmed failure',
    (tester) async {
      var requests = 0;
      final session = await signedInSession((_) async {
        requests++;
        if (requests == 2) throw http.ClientException('offline');
        final failed = requests >= 3;
        return reply(
          detailedOrderJson(
            orderStatus: failed ? 'failed' : 'out_for_delivery',
            deliveryStatus: failed ? 'failed' : 'picked_up',
            timeline: [
              {
                'id': 1,
                'event_type': 'stage_preparing',
                'to_status': 'preparing',
              },
              {
                'id': 5,
                'event_type': 'payment_updated',
                'from_status': 'preparing',
                'to_status': 'preparing',
              },
              {'id': 2, 'event_type': 'stage_ready', 'to_status': 'ready'},
              {
                'id': 3,
                'event_type': 'picked_up',
                'to_status': 'out_for_delivery',
              },
              {
                'id': 3,
                'event_type': 'picked_up',
                'to_status': 'out_for_delivery',
              },
              if (failed)
                {
                  'id': 4,
                  'event_type': 'delivery_failed',
                  'to_status': 'failed',
                },
            ],
          ),
        );
      });
      addTearDown(session.dispose);
      await tester.pumpWidget(
        wrap(
          LiveOrderDetailScreen(
            session: session,
            orderId: '11111111-1111-4111-8111-111111111111',
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Ready for pickup'), findsOneWidget);
      expect(find.text('Picked up'), findsNWidgets(2));
      await tester.pump(const Duration(seconds: 15));
      await tester.pumpAndSettle();
      expect(find.text('Showing last confirmed status'), findsOneWidget);
      expect(find.text('Preparing'), findsOneWidget);
      expect(find.text('Delivery failed'), findsNothing);
      await tester.pump(const Duration(seconds: 15));
      await tester.pumpAndSettle();
      expect(find.text('Showing last confirmed status'), findsNothing);
      expect(find.text('Picked up'), findsOneWidget);
      expect(find.text('Delivery failed'), findsWidgets);
      expect(find.text('Delivered'), findsNothing);
      await tester.pump(const Duration(seconds: 30));
      expect(requests, 3);
    },
  );
}

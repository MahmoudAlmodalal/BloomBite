import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/features/orders/live_order_detail_screen.dart';
import 'package:bloombite/features/orders/live_orders_screen.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

import 'checkout_quote_test.dart' show reply;
import 'identity_test.dart' show account;
import 'order_placement_test.dart' show orderJson;

AccountData detailedOrderJson({
  String id = '11111111-1111-4111-8111-111111111111',
  String reference = 'BB-A1B2C3D4',
  String orderStatus = 'preparing',
  String deliveryStatus = 'assigned',
  String paymentStatus = 'cash_due',
  int? prepTimeMinutes = 25,
  List<AccountData>? timeline,
}) {
  final base = orderJson(
    id: id,
    reference: reference,
    orderStatus: orderStatus,
    deliveryStatus: deliveryStatus,
    paymentStatus: paymentStatus,
  );
  base['prep_time_minutes'] = prepTimeMinutes;
  base['timeline'] =
      timeline ??
      [
        {
          'id': 1,
          'event_type': 'placed',
          'from_status': '',
          'to_status': 'awaiting_acceptance',
          'actor_id': 1,
          'actor_role': 'customer',
          'reason': '',
          'metadata': {},
          'created_at': '2026-12-19T12:00:00+00:00',
        },
        {
          'id': 2,
          'event_type': 'preparing',
          'from_status': 'awaiting_acceptance',
          'to_status': 'preparing',
          'actor_id': 2,
          'actor_role': 'restaurant',
          'reason': '',
          'metadata': {},
          'created_at': '2026-12-19T12:05:00+00:00',
        },
      ];
  return base;
}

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
  home: child,
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets('customer delivery code disappears on confirmed delivery', (
    tester,
  ) async {
    var delivered = false;
    final session = await signedInSession(
      (request) async => reply({
        ...detailedOrderJson(
          orderStatus: delivered ? 'delivered' : 'out_for_delivery',
          deliveryStatus: delivered ? 'delivered' : 'picked_up',
          paymentStatus: delivered ? 'paid' : 'cash_due',
        ),
        if (!delivered) 'delivery_code': '001234',
      }),
    );
    await tester.pumpWidget(
      wrap(
        LiveOrderDetailScreen(
          session: session,
          orderId: '11111111-1111-4111-8111-111111111111',
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('001234'), findsOneWidget);
    delivered = true;
    await tester.tap(find.byTooltip('Refresh'));
    await tester.pumpAndSettle();
    expect(find.text('001234'), findsNothing);
    expect(find.text('Paid'), findsOneWidget);
  });

  testWidgets(
    'delivery review and failure show no handoff code or collection',
    (tester) async {
      var failed = false;
      final session = await signedInSession(
        (request) async => reply(
          detailedOrderJson(
            orderStatus: failed ? 'failed' : 'delivery_review',
            deliveryStatus: failed ? 'failed' : 'picked_up',
            paymentStatus: failed ? 'uncollected' : 'cash_due',
          ),
        ),
      );
      await tester.pumpWidget(
        wrap(
          LiveOrderDetailScreen(
            session: session,
            orderId: '11111111-1111-4111-8111-111111111111',
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Delivery under review'), findsOneWidget);
      expect(find.text('Delivery code'), findsNothing);
      failed = true;
      await tester.tap(find.byTooltip('Refresh'));
      await tester.pumpAndSettle();
      expect(find.text('Delivery failed'), findsWidgets);
      expect(find.text('Cash not collected'), findsOneWidget);
      expect(find.text('Delivery code'), findsNothing);
      expect(find.text('Paid'), findsNothing);
    },
  );

  testWidgets('history lists live orders, filters Current vs Past, and refreshes status', (
    tester,
  ) async {
    final requestedScopes = <String>[];
    var currentOrderStatus = 'awaiting_acceptance';

    final session = await signedInSession((request) async {
      if (request.url.path.endsWith('/account/orders')) {
        final scope = request.url.queryParameters['scope'] ?? 'all';
        requestedScopes.add(scope);
        final current = detailedOrderJson(
          id: '11111111-1111-4111-8111-111111111111',
          reference: 'BB-CUR11111',
          orderStatus: currentOrderStatus,
          deliveryStatus: 'pending',
        );
        final past = detailedOrderJson(
          id: '22222222-2222-4222-8222-222222222222',
          reference: 'BB-PAST2222',
          orderStatus: 'delivered',
          deliveryStatus: 'delivered',
          paymentStatus: 'paid',
          prepTimeMinutes: null,
        );
        final orders = switch (scope) {
          'current' => [current],
          'past' => [past],
          _ => [current, past],
        };
        return reply({'orders': orders, 'scope': scope});
      }
      return reply({'error': 'not_found'}, 404);
    });
    addTearDown(session.dispose);

    await tester.pumpWidget(wrap(LiveOrdersScreen(session: session)));
    await tester.pumpAndSettle();

    expect(find.text('BB-CUR11111'), findsOneWidget);
    expect(find.text('BB-PAST2222'), findsOneWidget);
    expect(find.text('Awaiting restaurant acceptance'), findsOneWidget);

    await tester.tap(find.text('Current'));
    await tester.pumpAndSettle();
    expect(find.text('BB-CUR11111'), findsOneWidget);
    expect(find.text('BB-PAST2222'), findsNothing);

    await tester.tap(find.text('Past'));
    await tester.pumpAndSettle();
    expect(find.text('BB-PAST2222'), findsOneWidget);
    expect(find.text('BB-CUR11111'), findsNothing);

    // Server updates status, user goes back to Current and hits Refresh
    currentOrderStatus = 'preparing';
    await tester.tap(find.text('Current'));
    await tester.pumpAndSettle();
    expect(find.text('Preparing'), findsOneWidget);

    currentOrderStatus = 'out_for_delivery';
    await tester.tap(find.byTooltip('Refresh'));
    await tester.pumpAndSettle();
    expect(find.text('Out for delivery'), findsOneWidget);
    expect(requestedScopes, containsAll(['all', 'current', 'past']));
  });

  testWidgets('history shows empty state and error state without demo fallback', (tester) async {
    var shouldFail = false;
    final session = await signedInSession((request) async {
      if (request.url.path.endsWith('/account/orders')) {
        if (shouldFail) return reply({'error': 'server_error'}, 500);
        return reply({'orders': [], 'scope': 'all'});
      }
      return reply({'error': 'not_found'}, 404);
    });
    addTearDown(session.dispose);

    await tester.pumpWidget(wrap(LiveOrdersScreen(session: session)));
    await tester.pumpAndSettle();

    expect(find.text('No orders yet'), findsOneWidget);
    expect(find.text('Italiano'), findsNothing);
    expect(find.text('258741'), findsNothing);

    shouldFail = true;
    await tester.tap(find.byTooltip('Refresh'));
    await tester.pumpAndSettle();

    expect(find.text('Could not load orders'), findsOneWidget);
    expect(find.text('Retry'), findsOneWidget);
    expect(find.text('Italiano'), findsNothing);
  });

  testWidgets('detail screen renders bilingual snapshot, prep estimate, statuses, timeline', (
    tester,
  ) async {
    final session = await signedInSession((request) async {
      if (request.url.path.endsWith('/account/orders/11111111-1111-4111-8111-111111111111')) {
        return reply(detailedOrderJson());
      }
      return reply({'error': 'order_not_found'}, 404);
    });
    addTearDown(session.dispose);

    await tester.pumpWidget(
      wrap(
        LiveOrderDetailScreen(
          session: session,
          orderId: '11111111-1111-4111-8111-111111111111',
        ),
        locale: const Locale('ar'),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('BB-A1B2C3D4'), findsOneWidget);
    expect(find.text('سامبورو رامن'), findsOneWidget);
    expect(find.text('2 × رامن الدجاج'), findsOneWidget);
    expect(find.textContaining('25'), findsWidgets);
    expect(find.text('قيد التحضير'), findsWidgets);
    expect(find.text('تم تعيين سائق'), findsOneWidget);
    expect(
      tester.getSemantics(find.bySemanticsLabel('تم تعيين سائق')),
      isSemantics(isLiveRegion: true),
    );
    expect(find.text('نقدًا عند الاستلام'), findsOneWidget);
    expect(find.text('بانتظار قبول المطعم'), findsOneWidget);
  });

  testWidgets('detail screen handles 404 cleanly without demo fallback', (tester) async {
    final session = await signedInSession((request) async {
      return reply({'error': 'order_not_found'}, 404);
    });
    addTearDown(session.dispose);

    await tester.pumpWidget(
      wrap(
        LiveOrderDetailScreen(
          session: session,
          orderId: '99999999-9999-4999-8999-999999999999',
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Order not found'), findsOneWidget);
    expect(find.text('Italiano'), findsNothing);
    expect(find.text('258741'), findsNothing);
  });
}

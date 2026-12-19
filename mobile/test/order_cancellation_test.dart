import 'dart:convert';

import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/features/orders/live_orders.dart';
import 'package:bloombite/features/orders/order_cancel_controls.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

import 'checkout_quote_test.dart' show reply;
import 'identity_test.dart' show account;
import 'order_placement_test.dart' show orderJson;

LiveOrder makeOrder({
  String id = '11111111-1111-4111-8111-111111111111',
  String orderStatus = 'awaiting_acceptance',
  String deliveryStatus = 'pending',
  String paymentStatus = 'cash_due',
  String cancellationReason = '',
  List<AccountData> timeline = const [],
}) {
  final json = orderJson(
    id: id,
    orderStatus: orderStatus,
    deliveryStatus: deliveryStatus,
    paymentStatus: paymentStatus,
  );
  json['cancellation_reason'] = cancellationReason;
  json['timeline'] = timeline;
  return LiveOrder.fromJson(json);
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
  home: Scaffold(body: SingleChildScrollView(child: child)),
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets('cancel before acceptance posts to cancel endpoint and calls onUpdated', (
    tester,
  ) async {
    String? postedPath;
    String? postedMethod;
    Map<String, dynamic>? postedBody;
    LiveOrder? updatedOrder;
    var conflictCalls = 0;

    final session = await signedInSession((request) async {
      postedPath = request.url.path;
      postedMethod = request.method;
      postedBody = jsonDecode(request.body) as Map<String, dynamic>;
      final cancelled = orderJson(
        orderStatus: 'cancelled',
        deliveryStatus: 'cancelled',
        paymentStatus: 'cash_due',
      );
      cancelled['cancellation_reason'] = 'Changed my mind';
      return reply(cancelled);
    });
    addTearDown(session.dispose);

    await tester.pumpWidget(
      wrap(
        OrderCancelControls(
          order: makeOrder(orderStatus: 'awaiting_acceptance'),
          session: session,
          onUpdated: (order) => updatedOrder = order,
          onConflict: () => conflictCalls++,
        ),
      ),
    );

    await tester.enterText(find.byType(TextField), '  Changed my mind  ');
    await tester.tap(find.widgetWithText(ElevatedButton, 'Cancel order'));
    await tester.pumpAndSettle();

    expect(postedMethod, 'POST');
    expect(
      postedPath,
      '/api/v1/account/orders/11111111-1111-4111-8111-111111111111/cancel',
    );
    expect(postedBody, {'reason': 'Changed my mind'});
    expect(updatedOrder?.orderStatus, 'cancelled');
    expect(updatedOrder?.paymentStatus, 'cash_due');
    expect(conflictCalls, 0);
  });

  testWidgets('post-acceptance requires reason, posts cancel-request, and shows review banner', (
    tester,
  ) async {
    final requests = <http.Request>[];
    LiveOrder currentOrder = makeOrder(orderStatus: 'preparing');

    final session = await signedInSession((request) async {
      requests.add(request);
      final updated = orderJson(
        orderStatus: 'preparing',
        deliveryStatus: 'pending',
        paymentStatus: 'cash_due',
      );
      updated['cancellation_requested_at'] = '2026-12-19T13:00:00+00:00';
      updated['cancellation_request_reason'] = 'Wrong delivery address';
      updated['timeline'] = [
        {
          'id': 2,
          'event_type': 'cancellation_requested',
          'from_status': 'preparing',
          'to_status': 'preparing',
          'actor_id': 1,
          'actor_role': 'customer',
          'reason': 'Wrong delivery address',
          'metadata': {},
          'created_at': '2026-12-19T13:00:00+00:00',
        },
      ];
      return reply(updated);
    });
    addTearDown(session.dispose);

    await tester.pumpWidget(
      StatefulBuilder(
        builder: (context, setState) => wrap(
          OrderCancelControls(
            order: currentOrder,
            session: session,
            onUpdated: (order) => setState(() => currentOrder = order),
            onConflict: () {},
          ),
        ),
      ),
    );

    // Submitting without a reason shows validation error and does not call API
    await tester.tap(find.widgetWithText(ElevatedButton, 'Request cancellation'));
    await tester.pumpAndSettle();
    expect(find.text('Please enter a reason for your cancellation request.'), findsOneWidget);
    expect(requests, isEmpty);

    // Submitting with a reason posts to cancel-request and displays pending review banner
    await tester.enterText(find.byType(TextField), 'Wrong delivery address');
    await tester.tap(find.widgetWithText(ElevatedButton, 'Request cancellation'));
    await tester.pumpAndSettle();

    expect(requests, hasLength(1));
    expect(requests.single.method, 'POST');
    expect(
      requests.single.url.path,
      '/api/v1/account/orders/11111111-1111-4111-8111-111111111111/cancel-request',
    );
    expect(jsonDecode(requests.single.body), {'reason': 'Wrong delivery address'});
    expect(find.textContaining('operations team'), findsOneWidget);
    expect(find.textContaining('Wrong delivery address'), findsOneWidget);
    expect(find.text('Request cancellation'), findsNothing);
  });

  testWidgets('409 race conflict displays inline error and invokes onConflict', (tester) async {
    var conflictCalls = 0;
    LiveOrder? updatedOrder;

    final session = await signedInSession((request) async {
      return reply({'error': 'invalid_transition', 'order_status': 'accepted'}, 409);
    });
    addTearDown(session.dispose);

    await tester.pumpWidget(
      wrap(
        OrderCancelControls(
          order: makeOrder(orderStatus: 'awaiting_acceptance'),
          session: session,
          onUpdated: (order) => updatedOrder = order,
          onConflict: () => conflictCalls++,
        ),
      ),
    );

    await tester.tap(find.widgetWithText(ElevatedButton, 'Cancel order'));
    await tester.pumpAndSettle();

    expect(updatedOrder, isNull);
    expect(conflictCalls, 1);
    expect(
      find.text('This order was just updated. Please review its latest status.'),
      findsOneWidget,
    );
  });

  testWidgets('terminal and awaiting_payment statuses render nothing', (tester) async {
    final session = await signedInSession((request) async => reply({}, 200));
    addTearDown(session.dispose);

    for (final status in ['awaiting_payment', 'delivered', 'rejected', 'cancelled', 'expired']) {
      await tester.pumpWidget(
        wrap(
          OrderCancelControls(
            order: makeOrder(orderStatus: status),
            session: session,
            onUpdated: (_) {},
            onConflict: () {},
          ),
        ),
      );
      expect(find.byType(TextField), findsNothing);
      expect(find.byType(ElevatedButton), findsNothing);
      expect(find.byType(OutlinedButton), findsNothing);
    }
  });

  testWidgets('pending cancellation request shows from model fields when timeline is empty', (
    tester,
  ) async {
    final json = orderJson(
      orderStatus: 'accepted',
      deliveryStatus: 'pending',
      paymentStatus: 'cash_due',
    );
    json['cancellation_requested_at'] = '2026-12-19T14:00:00+00:00';
    json['cancellation_request_reason'] = 'Ordered wrong size';
    json['timeline'] = [];
    final order = LiveOrder.fromJson(json);

    expect(order.cancellationRequestedAt, isNotNull);
    expect(order.cancellationRequestReason, 'Ordered wrong size');

    final session = await signedInSession((request) async => reply({}, 200));
    addTearDown(session.dispose);

    await tester.pumpWidget(
      wrap(
        OrderCancelControls(
          order: order,
          session: session,
          onUpdated: (_) {},
          onConflict: () {},
          cancellationRequestedAt: order.cancellationRequestedAt,
          cancellationRequestReason: order.cancellationRequestReason,
        ),
      ),
    );
    expect(find.textContaining('operations team'), findsOneWidget);
    expect(find.textContaining('Ordered wrong size'), findsOneWidget);
    expect(find.text('Request cancellation'), findsNothing);
  });
}

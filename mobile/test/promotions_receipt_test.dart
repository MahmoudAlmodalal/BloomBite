import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/features/orders/live_order_detail_screen.dart';
import 'package:bloombite/features/orders/live_orders.dart';
import 'package:bloombite/features/orders/live_receipt_screen.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

import 'checkout_quote_test.dart' show reply;
import 'identity_test.dart' show account;
import 'live_orders_test.dart' show detailedOrderJson, wrap;

Future<CustomerSession> _sessionWithOrder(AccountData data) async {
  final session = CustomerSession(
    client: MockClient((request) async {
      if (request.url.path.endsWith('/native-login')) {
        return reply({...account, 'token': 'device'});
      }
      return reply(data);
    }),
  );
  await session.login('ada@example.org', 'pass');
  return session;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets('LiveReceiptScreen displays optional promotion_code', (tester) async {
    final json = {
      ...detailedOrderJson(),
      'discount': '10.00',
      'total': '97.50',
      'promotion_code': 'SAVE10',
    };
    final session = await _sessionWithOrder(json);
    addTearDown(session.dispose);

    await tester.pumpWidget(
      wrap(LiveReceiptScreen(order: LiveOrder.fromJson(json), session: session)),
    );
    await tester.pumpAndSettle();

    expect(find.text('Promotion code'), findsOneWidget);
    expect(find.text('SAVE10'), findsOneWidget);
    expect(find.text('10.00 ILS'), findsOneWidget);
  });

  testWidgets('LiveOrderDetailScreen shows promotion_code only when present', (tester) async {
    final withPromo = {
      ...detailedOrderJson(),
      'discount': '12.00',
      'promotion_code': 'WELCOME12',
    };
    final sessionWith = await _sessionWithOrder(withPromo);
    addTearDown(sessionWith.dispose);
    await tester.pumpWidget(
      wrap(
        LiveOrderDetailScreen(
          key: const ValueKey('with-promo'),
          session: sessionWith,
          orderId: withPromo['id'] as String,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Promotion code'), findsOneWidget);
    expect(find.text('WELCOME12'), findsOneWidget);

    final withoutPromo = detailedOrderJson(id: '22222222-2222-4222-8222-222222222222');
    final sessionWithout = await _sessionWithOrder(withoutPromo);
    addTearDown(sessionWithout.dispose);
    await tester.pumpWidget(
      wrap(
        LiveOrderDetailScreen(
          key: const ValueKey('without-promo'),
          session: sessionWithout,
          orderId: withoutPromo['id'] as String,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Promotion code'), findsNothing);
  });
}

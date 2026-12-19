import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/features/delivery/destination.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/main.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'catalog_repository_test.dart' show id, restaurant;
import 'destination_test.dart' show tap;
import 'identity_test.dart' show account, reply;

const terms = {
  'eligible': true,
  'mode': 'merchant',
  'fee': '6.25',
  'minimum_subtotal': '34.00',
  'currency': 'ILS',
};
const point = {
  'address': '7 Hill Street',
  'latitude': '31.550000',
  'longitude': '34.450000',
  'instructions': 'Knock twice',
  'confirmation': 'proof',
};

Future<void> openMenu(WidgetTester tester, CustomerSession session) async {
  final cafe = {
    ...restaurant,
    'name': {'en': 'Pilot Cafe', 'ar': 'مقهى'},
  };
  final repository = HttpCatalogRepository(
    client: MockClient(
      (request) async => http.Response.bytes(
        utf8.encode(
          jsonEncode(
            request.url.path.endsWith('/restaurants')
                ? {
                    'items': [cafe],
                  }
                : {...cafe, 'sections': []},
          ),
        ),
        200,
        headers: {'content-type': 'application/json'},
      ),
    ),
  );
  await tester.pumpWidget(
    BloomBiteApp(english: true, session: session, repository: repository),
  );
  await tester.pumpAndSettle();
  await tap(tester, 'Pilot Cafe');
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets('menu checks a confirmed guest point at this restaurant', (
    tester,
  ) async {
    final requests = <http.Request>[];
    final session = CustomerSession(
      client: MockClient((request) async {
        requests.add(request);
        return reply(terms);
      }),
    );
    session.destination.value = DeliveryDestination.fromJson(point);
    await openMenu(tester, session);
    expect(find.text('Confirmed pin'), findsOneWidget);
    expect(find.text('7 Hill Street'), findsNothing);
    expect(find.text('Merchant delivery'), findsOneWidget);
    expect(find.text('Delivery fee 6.25 ILS'), findsOneWidget);
    expect(find.text('Minimum order 34.00 ILS'), findsOneWidget);
    expect(requests.single.url.path, '/api/v1/delivery/coverage');
    expect(jsonDecode(requests.single.body), {
      'restaurant_id': id,
      'destination': point,
    });
    await tap(tester, 'Recheck delivery');
    expect(requests, hasLength(2));
  });

  testWidgets('coverage failure retries, then offers a different destination', (
    tester,
  ) async {
    var available = false;
    final session = CustomerSession(
      client: MockClient((request) async {
        if (!available) return reply({'error': 'coverage_unavailable'}, 503);
        return reply({'eligible': false});
      }),
    );
    session.destination.value = DeliveryDestination.fromJson(point);
    await openMenu(tester, session);
    expect(find.text('Outside the delivery area.'), findsNothing);
    expect(find.text('Could not check delivery.'), findsOneWidget);
    available = true;
    await tap(tester, 'Retry');
    expect(find.text('Outside the delivery area.'), findsOneWidget);
    expect(find.textContaining('ILS'), findsNothing);
    await tap(tester, 'Change address');
    expect(find.text('7 Hill Street'), findsOneWidget);
    await tap(tester, 'Edit');
    expect(find.text('Review destination'), findsOneWidget);
  });

  testWidgets('a withdrawn access point requires pin correction', (
    tester,
  ) async {
    var withdrawn = false;
    final session = CustomerSession(
      client: MockClient(
        (request) async => withdrawn
            ? reply({'error': 'unroutable_point'}, 400)
            : reply(terms),
      ),
    );
    session.destination.value = DeliveryDestination.fromJson(point);
    await openMenu(tester, session);
    withdrawn = true;
    await tap(tester, 'Recheck delivery');
    expect(
      find.text('Move the pin near an accessible road and confirm it again.'),
      findsOneWidget,
    );
    expect(find.textContaining('ILS'), findsNothing);
    expect(find.text('Outside the delivery area.'), findsNothing);
    await tap(tester, 'Change address');
    await tap(tester, 'Edit');
    expect(find.text('Review destination'), findsOneWidget);
  });

  testWidgets(
    'switching saved points drops stale terms and ignores a late reply',
    (tester) async {
      const home = {
        ...point,
        'id': 5,
        'name': 'My home',
        'revision': 1,
        'is_default': true,
      };
      final work = {
        ...point,
        'id': 9,
        'name': 'Office',
        'revision': 4,
        'address': 'North office',
      };
      final lateReply = Completer<http.Response>();
      final checks = <AccountData>[];
      final session = CustomerSession(
        client: MockClient((request) async {
          final path = request.url.path;
          if (path.endsWith('native-login')) {
            return reply({...account, 'token': 'sample'});
          }
          if (path.endsWith('session')) return reply(account);
          if (path.endsWith('account/addresses')) {
            return reply({
              'addresses': [home, work],
            });
          }
          if (path.endsWith('account/coverage')) {
            final data = jsonDecode(request.body) as AccountData;
            checks.add(data);
            if (data['address_id'] == 9) return lateReply.future;
            if (checks.length == 1) return reply(terms);
            return reply({...terms, 'mode': 'platform', 'fee': '3.00'});
          }
          return reply({'error': 'unexpected'}, 400);
        }),
      );
      await session.login('ada@example.org', 'password');
      await openMenu(tester, session);
      expect(find.text('Delivery fee 6.25 ILS'), findsOneWidget);
      await tap(tester, 'Change address');
      final other = find.text('Use address').last;
      await tester.ensureVisible(other);
      await tester.pumpAndSettle();
      await tester.tap(other);
      await tester.pumpAndSettle();
      expect(find.text('Checking delivery…'), findsOneWidget);
      expect(find.textContaining('ILS'), findsNothing);
      await tap(tester, 'Change address');
      await tap(tester, 'Use address');
      expect(find.text('Platform delivery'), findsOneWidget);
      lateReply.complete(reply({'error': 'address_not_found'}, 404));
      await tester.pumpAndSettle();
      expect(find.text('Delivery fee 3.00 ILS'), findsOneWidget);
      expect(find.text('Outside the delivery area.'), findsNothing);
      expect(checks, [
        {'restaurant_id': id, 'address_id': 5, 'revision': 1},
        {'restaurant_id': id, 'address_id': 9, 'revision': 4},
        {'restaurant_id': id, 'address_id': 5, 'revision': 1},
      ]);
    },
  );

  testWidgets('a changed default needs confirmation before showing terms', (
    tester,
  ) async {
    final session = CustomerSession(
      client: MockClient((request) async {
        final path = request.url.path;
        if (path.endsWith('native-login')) {
          return reply({...account, 'token': 'sample'});
        }
        if (path.endsWith('session')) return reply(account);
        if (path.endsWith('account/addresses')) {
          return reply({
            'addresses': [
              {
                ...point,
                'id': 5,
                'name': 'My home',
                'revision': 1,
                'is_default': true,
              },
            ],
          });
        }
        return reply({'error': 'address_changed'}, 409);
      }),
    );
    await session.login('ada@example.org', 'password');
    await openMenu(tester, session);
    expect(
      find.text('Choose or confirm your destination again.'),
      findsOneWidget,
    );
    expect(find.textContaining('ILS'), findsNothing);
  });

  testWidgets(
    'a removed selection disappears before the replacement default loads',
    (tester) async {
      final replacement = Completer<http.Response>();
      const old = {
        ...point,
        'id': 5,
        'revision': 1,
        'name': 'Old address',
        'is_default': true,
      };
      var deleted = false;
      final session = CustomerSession(
        client: MockClient((request) async {
          final path = request.url.path;
          if (path.endsWith('native-login')) {
            return reply({...account, 'token': 'sample'});
          }
          if (path.endsWith('session')) return reply(account);
          if (path.endsWith('account/addresses')) {
            if (deleted) return replacement.future;
            return reply({
              'addresses': [old],
            });
          }
          final ref = jsonDecode(request.body) as AccountData;
          if (deleted && ref['address_id'] == 5) {
            return reply({'error': 'address_not_found'}, 404);
          }
          return reply(terms);
        }),
      );
      await session.login('ada@example.org', 'password');
      await openMenu(tester, session);
      expect(find.text('Old address'), findsOneWidget);
      deleted = true;
      await tap(tester, 'Recheck delivery');
      expect(find.text('Old address'), findsNothing);
      expect(find.textContaining('ILS'), findsNothing);
      replacement.complete(
        reply({
          'addresses': [
            {...old, 'id': 7, 'name': 'Replacement'},
          ],
        }),
      );
      await tester.pumpAndSettle();
      expect(find.text('Replacement'), findsOneWidget);
      expect(find.text('Delivery fee 6.25 ILS'), findsOneWidget);
    },
  );

  testWidgets('a stale address list cannot reselect a removed default', (
    tester,
  ) async {
    var attempts = 0;
    final session = CustomerSession(
      client: MockClient((request) async {
        final path = request.url.path;
        if (path.endsWith('native-login')) {
          return reply({...account, 'token': 'sample'});
        }
        if (path.endsWith('session')) return reply(account);
        if (path.endsWith('account/addresses')) {
          return reply({
            'addresses': [
              {
                ...point,
                'id': 5,
                'revision': 1,
                'name': 'Removed',
                'is_default': true,
              },
            ],
          });
        }
        attempts++;
        if (attempts > 1) return reply(terms);
        return reply({'error': 'address_not_found'}, 404);
      }),
    );
    await session.login('ada@example.org', 'password');
    await openMenu(tester, session);
    expect(find.text('Removed'), findsNothing);
    expect(
      find.text('Choose a destination to check delivery.'),
      findsOneWidget,
    );
    expect(attempts, 1);
  });
}

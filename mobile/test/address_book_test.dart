import 'dart:convert';

import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/main.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';

import 'destination_test.dart' show fill, tap;
import 'identity_test.dart' show account, reply;

const home = {
  'name': 'Home',
  'address': '1 Olive Lane',
  'instructions': 'Knock twice',
  'latitude': '31.500000',
  'longitude': '34.400000',
  'id': 7,
  'revision': 1,
  'is_default': true,
};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'a customer opens the web default and saves a second named address',
    (tester) async {
      final writes = <AccountData>[];
      final work = {
        'address': '5 Palm Street',
        'instructions': 'Reception',
        'latitude': '31.520000',
        'longitude': '34.450000',
      };
      final rows = [home];
      final session = CustomerSession(
        client: MockClient((request) async {
          final path = request.url.path;
          if (path.endsWith('native-login')) {
            return reply({...account, 'token': 'credential'});
          }
          if (path.endsWith('session')) return reply(account);
          if (request.method == 'POST') {
            final payload = jsonDecode(request.body) as AccountData;
            writes.add(payload);
            if (path.endsWith('confirm')) {
              return reply({
                'destination': {...work, 'confirmation': 'proof'},
              });
            }
            rows.add({
              ...work,
              'name': 'Work',
              'id': 8,
              'revision': 1,
              'is_default': false,
            });
          }
          return reply({'addresses': rows});
        }),
      );
      await session.login('ada@example.org', 'password');
      await tester.pumpWidget(BloomBiteApp(english: true, session: session));
      await tester.pumpAndSettle();
      await tap(tester, 'Account');
      await tap(tester, 'Delivery address');
      expect(find.text('1 Olive Lane'), findsOneWidget);
      expect(find.text('Knock twice'), findsOneWidget);
      expect(find.text('Default'), findsOneWidget);
      await tap(tester, 'Add address');
      await fill(tester, 'Address name', 'Work');
      await fill(tester, 'Street address', '5 Palm Street');
      await fill(tester, 'Entrance directions', 'Reception');
      await fill(tester, 'Latitude', '31.52');
      await fill(tester, 'Longitude', '34.45');
      await tap(tester, 'Review destination');
      await tap(tester, 'Confirm and save');
      expect(writes, [
        work,
        {
          'action': 'create',
          'name': 'Work',
          'destination': {...work, 'confirmation': 'proof'},
        },
      ]);
      expect(find.text('5 Palm Street'), findsOneWidget);
      expect(find.text('Default'), findsOneWidget);
    },
  );

  testWidgets(
    'edit reconfirms the point, changing the default and deleting preserve a valid selection',
    (tester) async {
      final writes = <AccountData>[];
      final initialWork = {
        ...home,
        'id': 9,
        'name': 'Work',
        'address': 'Tower',
        'is_default': false,
      };
      final changedHome = {
        ...home,
        'revision': 2,
        'latitude': '31.750000',
        'instructions': 'Main gate',
      };
      final fields = {
        'address': '1 Olive Lane',
        'instructions': 'Main gate',
        'latitude': '31.750000',
        'longitude': '34.400000',
      };
      var rows = [home, initialWork];
      final session = CustomerSession(
        client: MockClient((request) async {
          final path = request.url.path;
          if (path.endsWith('native-login')) {
            return reply({...account, 'token': 'credential'});
          }
          if (path.endsWith('session')) return reply(account);
          if (request.method == 'POST') {
            final payload = jsonDecode(request.body) as AccountData;
            writes.add(payload);
            if (path.endsWith('confirm')) {
              return reply({
                'destination': {...fields, 'confirmation': 'new-proof'},
              });
            }
            rows = switch (payload['action']) {
              'update' => [changedHome, initialWork],
              'default' => [
                {...changedHome, 'is_default': false},
                {...initialWork, 'is_default': true},
              ],
              'remove' => [
                {...initialWork, 'is_default': true},
              ],
              _ => throw StateError('Unexpected action'),
            };
          }
          return reply({'addresses': rows});
        }),
      );
      await session.login('ada@example.org', 'password');
      await tester.pumpWidget(BloomBiteApp(english: true, session: session));
      await tester.pumpAndSettle();
      await tap(tester, 'Set destination');
      await tap(tester, 'Edit');
      await fill(tester, 'Latitude', '31.75');
      await fill(tester, 'Entrance directions', 'Main gate');
      await tap(tester, 'Review destination');
      expect(writes, isEmpty);
      await tap(tester, 'Confirm and save');
      expect(find.text('Main gate'), findsOneWidget);
      await tap(tester, 'Make default');
      await tap(tester, 'Remove');
      await tap(tester, 'Delete address');
      expect(find.text('Main gate'), findsNothing);
      expect(find.text('Selected'), findsOneWidget);
      expect(find.text('Default'), findsOneWidget);
      expect(writes, [
        fields,
        {
          'action': 'update',
          'id': 7,
          'revision': 1,
          'name': 'Home',
          'destination': {...fields, 'confirmation': 'new-proof'},
        },
        {'action': 'default', 'id': 9, 'revision': 1},
        {'action': 'remove', 'id': 7, 'revision': 2},
      ]);
      await tap(tester, 'Use address');
      expect(find.text('Set destination'), findsOneWidget);
    },
  );

  testWidgets('an expired session drops all address details', (tester) async {
    final session = CustomerSession(
      client: MockClient((request) async {
        final path = request.url.path;
        if (path.endsWith('native-login')) {
          return reply({...account, 'token': 'credential'});
        }
        if (path.endsWith('session')) return reply(account);
        if (request.method == 'POST') {
          return reply({'error': 'unauthorized'}, 401);
        }
        return reply({
          'addresses': [home],
        });
      }),
    );
    await session.login('ada@example.org', 'password');
    await tester.pumpWidget(BloomBiteApp(english: true, session: session));
    await tester.pumpAndSettle();
    await tap(tester, 'Set destination');
    expect(find.text('Knock twice'), findsOneWidget);
    await tap(tester, 'Remove');
    await tap(tester, 'Delete address');
    expect(find.text('Knock twice', skipOffstage: false), findsNothing);
    await tap(tester, 'Account');
    expect(find.text('Sign in'), findsOneWidget);
  });
}

import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/main_driver.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

const account = {
  'id': 1,
  'name': 'Ada',
  'email': 'ada@example.org',
  'language': 'en',
  'theme': 'light',
  'phone': '',
  'has_photo': false,
  'grant_id': 2,
  'grants': [
    {'id': 1, 'role': 'customer'},
    {'id': 2, 'role': 'driver'},
  ],
};

http.Response reply(Object body, [int code = 200]) =>
    http.Response(jsonEncode(body), code);

Future<void> start(WidgetTester tester, MockClientHandler handler) async {
  await tester.pumpWidget(
    DriverApp(
      session: CustomerSession(driver: true, client: MockClient(handler)),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> signIn(WidgetTester tester) async {
  expect(find.text('Driver sign-in'), findsOneWidget);
  await tester.enterText(find.byType(TextField).first, 'ada@example.org');
  await tester.enterText(find.byType(TextField).last, 'secret');
  await tester.tap(find.text('Sign in'));
  await tester.pumpAndSettle();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(
    () => FlutterSecureStorage.setMockInitialValues({
      'bloombite.account': 'customer-token',
    }),
  );

  for (final merchant in [false, true]) {
    testWidgets(
      'driver availability, reconnect and suspension (merchant=$merchant)',
      (tester) async {
        var available = false;
        var enabled = false;
        final suspended = Completer<http.Response>();
        var revoking = false;
        final calls = <http.Request>[];
        final writes = <bool>[];
        Future<http.Response> service(http.Request request) async {
          calls.add(request);
          if (request.url.path == '/api/v1/auth/native-login') {
            return reply({...account, 'token': 'driver-token'});
          }
          if (request.url.path == '/api/v1/auth/session') return reply(account);
          if (revoking) return suspended.future;
          if (request.method == 'POST') {
            final body = jsonDecode(request.body);
            available = body['available'] as bool;
            writes.add(available);
          }
          return reply({
            'grant_id': 2,
            'mode': merchant ? 'merchant' : 'platform',
            'restaurant_id': merchant ? 'cafe-id' : null,
            'restaurant_name': merchant ? 'Cafe' : null,
            'enabled': enabled,
            'available': available,
            'eligible': available && enabled,
          });
        }

        await start(tester, service);
        await signIn(tester);
        expect(
          find.text(merchant ? 'Restaurant · Cafe' : 'Platform fleet'),
          findsOneWidget,
        );
        expect(find.text('Offers are paused for this fleet.'), findsOneWidget);
        await tester.tap(find.byType(Switch));
        await tester.pumpAndSettle();
        expect(writes, [true]);
        expect(find.text('Ready to receive offers'), findsNothing);

        enabled = true;
        await tester.pumpWidget(const SizedBox());
        await start(tester, service);
        expect(find.text('Ready to receive offers'), findsOneWidget);
        expect(tester.widget<Switch>(find.byType(Switch)).value, isTrue);
        await tester.tap(find.byType(Switch));
        await tester.pumpAndSettle();
        expect(writes, [true, false]);
        expect(find.text('Unavailable for offers'), findsOneWidget);

        revoking = true;
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.inactive,
        );
        await tester.pump();
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pump();
        expect(find.byType(Switch), findsNothing);
        suspended.complete(reply({'error': 'unauthorized'}, 401));
        await tester.pumpAndSettle();
        expect(find.text('Driver sign-in'), findsOneWidget);
        expect(jsonDecode(calls.first.body)['workspace'], 'driver');
        expect(calls.first.headers['Authorization'], isNull);
        for (final request in calls.skip(1)) {
          expect(request.headers['Authorization'], 'Bearer driver-token');
          if (request.url.path == '/api/v1/auth/session') continue;
          if (request.url.path == '/api/v1/delivery/alerts') {
            expect(request.url.queryParameters['grant_id'], '2');
            continue;
          }
          expect(request.url.path, '/api/v1/delivery/driver');
          if (request.method == 'GET') {
            expect(request.url.queryParameters, {'grant_id': '2'});
          } else {
            final body = jsonDecode(request.body);
            expect(body, {'grant_id': 2, 'available': isA<bool>()});
          }
        }
        expect(find.byType(Switch), findsNothing);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  testWidgets(
    'a failed write requires confirmation and a live suspension closes the shift',
    (tester) async {
      var suspended = false;
      await start(tester, (request) async {
        if (request.url.path.endsWith('native-login')) {
          return reply({...account, 'token': 'driver-token'});
        }
        if (suspended) return reply({'error': 'driver_not_approved'}, 403);
        if (request.method == 'POST') return reply({'error': 'retry'}, 409);
        return reply({
          'grant_id': 2,
          'mode': 'platform',
          'enabled': true,
          'available': false,
          'eligible': false,
        });
      });
      await signIn(tester);
      await tester.tap(find.byType(Switch));
      await tester.pumpAndSettle();
      expect(find.byType(Switch), findsNothing);
      expect(find.text('Ready to receive offers'), findsNothing);
      await tester.tap(find.text('Refresh'));
      await tester.pumpAndSettle();
      expect(tester.widget<Switch>(find.byType(Switch)).value, isFalse);
      suspended = true;
      await tester.pump(const Duration(seconds: 30));
      await tester.pumpAndSettle();
      expect(find.text('Driver sign-in'), findsOneWidget);
      expect(find.byType(Switch), findsNothing);
      await tester.pumpWidget(const SizedBox());
    },
  );

  for (final pending in [true, false]) {
    testWidgets(
      'reject unapproved driver or selected customer (pending=$pending)',
      (tester) async {
        final calls = <String>[];
        await start(tester, (request) async {
          calls.add(request.url.path);
          return pending
              ? reply({'error': 'driver_not_approved'}, 403)
              : reply({...account, 'grant_id': 1, 'token': 'other'});
        });
        await signIn(tester);
        expect(calls, ['/api/v1/auth/native-login']);
        expect(
          find.text('An approved driver account is required.'),
          findsOneWidget,
        );
        expect(find.byType(Switch), findsNothing);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  for (final lostResponse in [false, true]) {
    testWidgets(
      'pickup directions and confirmation (lost response=$lostResponse)',
      (tester) async {
        var ready = false;
        var pickedUp = false;
        final links = <Uri>[];
        final attempts = <Object>[];
        final address = lostResponse ? '42 Olive Street & Main #4' : '';
        final service = MockClient((request) async {
          if (request.url.path.endsWith('native-login')) {
            return reply({...account, 'token': 'driver-token'});
          }
          if (request.method == 'POST') {
            expect(request.url.path, '/api/v1/delivery/pickup');
            expect(request.headers['Authorization'], 'Bearer driver-token');
            final body = jsonDecode(request.body);
            attempts.add(body);
            if (body['code'] != '012345') {
              return reply({'error': 'invalid_pickup_code'}, 400);
            }
            pickedUp = true;
            if (lostResponse) throw http.ClientException('Lost response');
            return reply({
              'status': 'picked_up',
              'order_status': 'out_for_delivery',
            });
          }
          return reply({
            'grant_id': 2,
            'mode': 'platform',
            'enabled': true,
            'available': true,
            'eligible': true,
            'trips': [
              {
                'offer_id': 'offer-1',
                'reference': 'BB-123',
                'restaurant': 'Cafe',
                'order_status': pickedUp
                    ? 'out_for_delivery'
                    : ready
                    ? 'ready'
                    : 'preparing',
                'status': pickedUp ? 'picked_up' : 'assigned',
                if (!pickedUp) 'pickup_address': address,
              },
            ],
          });
        });
        await tester.pumpWidget(
          DriverApp(
            session: CustomerSession(driver: true, client: service),
            openMap: (uri) async {
              links.add(uri);
              return true;
            },
          ),
        );
        await tester.pumpAndSettle();
        await signIn(tester);
        expect(find.text('Confirm pickup'), findsNothing);
        await tester.tap(find.text('Pickup directions'));
        await tester.pumpAndSettle();
        expect(links.single.origin, 'https://www.google.com');
        expect(links.single.path, '/maps/dir/');
        expect(links.single.queryParameters, {
          'api': '1',
          'destination': address.isEmpty ? 'Cafe' : address,
        });
        ready = true;
        await tester.tap(find.text('Refresh'));
        await tester.pumpAndSettle();
        final confirm = find.text('Confirm pickup');
        await tester.enterText(find.byType(TextField), '12');
        await tester.pumpAndSettle();
        await tester.ensureVisible(confirm);
        await tester.tap(confirm);
        expect(attempts, isEmpty);
        for (final code in ['111111', '012345']) {
          await tester.enterText(find.byType(TextField), code);
          await tester.pumpAndSettle();
          await tester.ensureVisible(confirm);
          await tester.tap(confirm);
          await tester.pumpAndSettle();
          expect(attempts.last, {
            'grant_id': 2,
            'offer_id': 'offer-1',
            'code': code,
          });
          if (!pickedUp) {
            expect(
              find.textContaining('Incorrect pickup code'),
              findsOneWidget,
            );
          }
        }
        expect(attempts, hasLength(2));
        if (lostResponse) {
          expect(find.textContaining('Out for delivery'), findsNothing);
          await tester.tap(find.text('Refresh'));
          await tester.pumpAndSettle();
        }
        expect(find.text('Picked up · Out for delivery'), findsOneWidget);
        expect(find.text('Pickup directions'), findsNothing);
        expect(confirm, findsNothing);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  for (final prepaid in [true, false]) {
    testWidgets(
      'delivery requires customer proof and exact payment (prepaid=$prepaid)',
      (tester) async {
        var completed = false;
        final attempts = <Object>[];
        await start(tester, (request) async {
          if (request.url.path.endsWith('native-login')) {
            return reply({...account, 'token': 'driver-token'});
          }
          if (request.method == 'POST') {
            expect(request.url.path, '/api/v1/delivery/complete');
            expect(request.headers['Authorization'], 'Bearer driver-token');
            final body = jsonDecode(request.body);
            attempts.add(body);
            if (body['code'] != '012345') {
              return reply({'error': 'invalid_delivery_code'}, 400);
            }
            final firstCompletion = !completed;
            completed = true;
            if (!prepaid && firstCompletion) {
              throw http.ClientException('Response lost after collection');
            }
            return reply({'status': 'delivered', 'order_status': 'delivered'});
          }
          return reply({
            'grant_id': 2,
            'mode': 'platform',
            'enabled': true,
            'available': true,
            'eligible': true,
            'trips': [
              if (!completed)
                {
                  'offer_id': 'offer-1',
                  'reference': 'BB-123',
                  'restaurant': 'Cafe',
                  'order_status': 'out_for_delivery',
                  'status': 'picked_up',
                  if (prepaid)
                    'prepaid': true
                  else ...{
                    'cash_due': '35.20',
                    'currency': 'ILS',
                  },
                },
            ],
          });
        });
        await signIn(tester);
        final confirm = find.widgetWithText(FilledButton, 'Confirm delivery');
        final fields = find.byType(TextField);
        expect(tester.widget<FilledButton>(confirm).onPressed, isNull);
        expect(find.text('Customer delivery code'), findsOneWidget);
        await tester.enterText(fields.last, '111111');
        await tester.pumpAndSettle();
        if (prepaid) {
          expect(find.text('Prepaid · Do not collect cash'), findsOneWidget);
          expect(fields, findsOneWidget);
          expect(find.text('Cash collected'), findsNothing);
        } else {
          expect(find.text('Cash due · 35.20 ILS'), findsOneWidget);
          expect(find.text('Cash collected'), findsOneWidget);
          for (final cash in ['35.19', '35.21', '35.201']) {
            await tester.enterText(fields.first, cash);
            await tester.pumpAndSettle();
            expect(tester.widget<FilledButton>(confirm).onPressed, isNull);
            expect(
              find.textContaining('Collect the exact amount'),
              findsOneWidget,
            );
          }
          await tester.enterText(fields.first, '35.2');
          await tester.pumpAndSettle();
        }
        expect(attempts, isEmpty);
        await tester.ensureVisible(confirm);
        await tester.tap(confirm);
        await tester.pumpAndSettle();
        expect(find.textContaining('Incorrect delivery code'), findsOneWidget);
        await tester.enterText(fields.last, '012345');
        await tester.pumpAndSettle();
        await tester.ensureVisible(confirm);
        await tester.tap(confirm);
        await tester.pumpAndSettle();
        expect(attempts, [
          for (final code in ['111111', '012345', if (!prepaid) '012345'])
            {
              'grant_id': 2,
              'offer_id': 'offer-1',
              'code': code,
              if (!prepaid) 'cash_collected': '35.20',
            },
        ]);
        expect(find.text('Delivered · BB-123'), findsOneWidget);
        expect(find.text('Cafe · BB-123'), findsNothing);
        expect(confirm, findsNothing);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  for (final prepaid in [true, false]) {
    testWidgets(
      'report pauses delivery and retries lost response (prepaid=$prepaid)',
      (tester) async {
        final writes = <Object>[];
        var closed = false;
        await start(tester, (request) async {
          if (request.url.path.endsWith('native-login')) {
            return reply({...account, 'token': 'driver-token'});
          }
          if (request.method == 'POST') {
            expect(request.url.path, '/api/v1/delivery/cases');
            expect(request.headers['Authorization'], 'Bearer driver-token');
            writes.add(jsonDecode(request.body));
            if (writes.length == 1) throw http.ClientException('Response lost');
            return reply({'case_id': 'case-1'});
          }
          return reply({
            'grant_id': 2,
            'mode': 'platform',
            'enabled': true,
            'available': true,
            'eligible': true,
            'trips': [
              if (!closed)
                {
                  'offer_id': 'offer-1',
                  'reference': 'BB-123',
                  'restaurant': 'Cafe',
                  'order_status': writes.isEmpty
                      ? 'out_for_delivery'
                      : 'delivery_review',
                  'status': 'picked_up',
                  if (writes.isEmpty) ...{
                    'attempt': 2,
                    if (prepaid)
                      'prepaid': true
                    else ...{
                      'cash_due': '35.00',
                      'currency': 'ILS',
                    },
                  },
                },
            ],
          });
        });
        await signIn(tester);
        final report = find.text('Report a problem');
        await tester.ensureVisible(report);
        await tester.tap(report);
        await tester.pumpAndSettle();
        expect(find.text('Confirm delivery'), findsNothing);
        expect(
          find.text('Cash discrepancy'),
          prepaid ? findsNothing : findsOneWidget,
        );
        expect(find.text('Failed handoff'), findsOneWidget);
        await tester.tap(
          find.text(prepaid ? 'Unreachable destination' : 'Cash discrepancy'),
        );
        await tester.pumpAndSettle();
        final submit = find.widgetWithText(FilledButton, 'Send report');
        expect(tester.widget<FilledButton>(submit).onPressed, isNull);
        await tester.enterText(find.byType(TextField).last, 'Driver notes');
        if (!prepaid) {
          await tester.enterText(find.byType(TextField).first, '35');
          await tester.pumpAndSettle();
          expect(tester.widget<FilledButton>(submit).onPressed, isNull);
          await tester.enterText(find.byType(TextField).first, '10.5');
        }
        await tester.pumpAndSettle();
        await tester.ensureVisible(submit);
        await tester.tap(submit);
        await tester.pumpAndSettle();
        final payload = {
          'grant_id': 2,
          'offer_id': 'offer-1',
          'attempt': 2,
          'reason': prepaid ? 'unreachable' : 'cash_discrepancy',
          'details': 'Driver notes',
          if (!prepaid) 'cash_offered': '10.50',
        };
        expect(writes, [payload, payload]);
        expect(find.textContaining('Wait for operations'), findsOneWidget);
        expect(find.text('Confirm delivery'), findsNothing);
        expect(report, findsNothing);
        expect(find.byType(TextField), findsNothing);
        closed = true;
        await tester.tap(find.text('Refresh'));
        await tester.pumpAndSettle();
        expect(find.text('Cafe · BB-123'), findsNothing);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  for (final action in ['accept', 'decline', 'expire']) {
    testWidgets('driver can handle a trip offer: $action', (tester) async {
      var status = 'offered';
      final writes = <Object>[];
      await start(tester, (request) async {
        if (request.url.path.endsWith('native-login')) {
          return reply({...account, 'token': 'driver-token'});
        }
        if (request.method == 'POST') {
          expect(request.url.path, '/api/v1/delivery/offers');
          expect(request.headers['Authorization'], 'Bearer driver-token');
          writes.add(jsonDecode(request.body));
          status = action == 'accept' ? 'assigned' : 'declined';
          return reply({'status': status});
        }
        return reply({
          'grant_id': 2,
          'mode': 'platform',
          'enabled': true,
          'available': true,
          'eligible': true,
          'trips': [
            if (status != 'declined')
              {
                'offer_id': 'offer-1',
                'reference': 'BB-123',
                'restaurant': 'Cafe',
                'order_status': 'ready',
                'status': status,
                'expires_at': status == 'assigned'
                    ? null
                    : DateTime.now()
                          .toUtc()
                          .add(const Duration(seconds: 5))
                          .toIso8601String(),
              },
          ],
        });
      });
      await signIn(tester);
      expect(find.text('Cafe · BB-123'), findsOneWidget);
      expect(find.text('Ready for pickup'), findsOneWidget);
      expect(find.text('Pickup directions'), findsNothing);
      expect(find.text('Confirm pickup'), findsNothing);
      expect(find.text('Accept'), findsOneWidget);
      expect(find.text('Decline'), findsOneWidget);
      if (action == 'expire') {
        await tester.pump(const Duration(seconds: 6));
        expect(find.text('Offer expired'), findsOneWidget);
        expect(writes, isEmpty);
      } else {
        await tester.tap(find.text(action == 'accept' ? 'Accept' : 'Decline'));
        await tester.pumpAndSettle();
        expect(writes, [
          {'grant_id': 2, 'offer_id': 'offer-1', 'action': action},
        ]);
        if (action == 'accept') {
          expect(find.text('Assigned to you'), findsOneWidget);
        } else {
          expect(find.text('Cafe · BB-123'), findsNothing);
        }
      }
      expect(find.text('Accept'), findsNothing);
      expect(find.text('Decline'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    });
  }
}

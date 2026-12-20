import 'dart:convert';

import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/main_driver.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

Map<String, dynamic> _driverAccount({
  int id = 10,
  int grantId = 20,
  String language = 'en',
  String email = 'driver-a@example.org',
}) => {
  'id': id,
  'name': 'Driver',
  'email': email,
  'language': language,
  'theme': 'light',
  'phone': '',
  'has_photo': false,
  'grant_id': grantId,
  'grants': [
    {'id': grantId, 'role': 'driver'},
  ],
};

http.Response _json(Object body, [int status = 200]) =>
    http.Response.bytes(
      utf8.encode(jsonEncode(body)),
      status,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );

Future<void> _start(WidgetTester tester, MockClientHandler handler) async {
  await tester.pumpWidget(
    DriverApp(
      session: CustomerSession(driver: true, client: MockClient(handler)),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> _signIn(
  WidgetTester tester, {
  String email = 'driver-a@example.org',
}) async {
  await tester.enterText(find.byType(TextField).first, email);
  await tester.enterText(find.byType(TextField).last, 'secret');
  await tester.tap(find.text('Sign in'));
  await tester.pumpAndSettle();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'deduplicates incoming alerts, scopes to driver account, and opens verified offer',
    (tester) async {
      final expiresAt = DateTime.now()
          .toUtc()
          .add(const Duration(minutes: 2))
          .toIso8601String();
      final seenQueries = <Map<String, String>>[];
      var alertForB = false;

      await _start(tester, (request) async {
        if (request.url.path == '/api/v1/auth/native-login') {
          final email = jsonDecode(request.body)['email'] as String;
          alertForB = email == 'driver-b@example.org';
          return _json({
            ..._driverAccount(
              id: alertForB ? 11 : 10,
              grantId: alertForB ? 21 : 20,
              email: email,
            ),
            'token': alertForB ? 'token-b' : 'token-a',
          });
        }
        if (request.url.path == '/api/v1/auth/logout') {
          return _json({'ok': true});
        }
        if (request.url.path == '/api/v1/delivery/driver') {
          final grantId = request.url.queryParameters['grant_id'];
          return _json({
            'grant_id': int.parse(grantId!),
            'mode': 'platform',
            'enabled': true,
            'available': true,
            'eligible': true,
            'trips': alertForB
                ? []
                : [
                    {
                      'offer_id': 'offer-a',
                      'reference': 'BB-AAA11111',
                      'restaurant': 'Alpha Cafe',
                      'order_status': 'ready',
                      'status': 'offered',
                      'expires_at': expiresAt,
                    },
                  ],
          });
        }
        if (request.url.path == '/api/v1/delivery/alerts') {
          seenQueries.add(request.url.queryParameters);
          if (alertForB) return _json({'alerts': []});
          final alert = {
            'id': 'trip-offer:offer-a',
            'kind': 'trip_offer',
            'offer_id': 'offer-a',
            'reference': 'BB-AAA11111',
            'restaurant': 'Alpha Cafe',
            'title': 'Trip offer BB-AAA11111',
            'message': 'Trip offer from Alpha Cafe for order BB-AAA11111.',
            'order_status': 'ready',
            'status': 'offered',
            'expires_at': expiresAt,
            'created_at': expiresAt,
          };
          // Duplicate alert payload must render only once.
          return _json({'alerts': [alert, alert]});
        }
        if (request.url.path == '/api/v1/delivery/alerts/open') {
          expect(request.url.queryParameters['grant_id'], '20');
          expect(request.url.queryParameters['offer_id'], 'offer-a');
          return _json({
            'actionable': true,
            'alert': {'id': 'trip-offer:offer-a'},
            'trip': {
              'offer_id': 'offer-a',
              'reference': 'BB-AAA11111',
              'restaurant': 'Alpha Cafe',
              'order_status': 'ready',
              'status': 'offered',
              'expires_at': expiresAt,
            },
          });
        }
        return _json({'error': 'not_found'}, 404);
      });

      await _signIn(tester, email: 'driver-a@example.org');
      expect(find.text('Trip offer BB-AAA11111'), findsOneWidget);
      expect(find.text('Open offer'), findsOneWidget);
      expect(seenQueries.first['grant_id'], '20');
      expect(seenQueries.first['locale'], 'en');

      await tester.tap(find.text('Open offer'));
      await tester.pumpAndSettle();
      expect(find.text('Alpha Cafe · BB-AAA11111'), findsOneWidget);
      expect(find.text('Accept'), findsOneWidget);

      // Switching to Driver B clears Driver A's alerts and trips completely.
      await tester.ensureVisible(find.text('Sign out'));
      await tester.tap(find.text('Sign out'));
      await tester.pumpAndSettle();
      await _signIn(tester, email: 'driver-b@example.org');
      expect(find.text('Trip offer BB-AAA11111'), findsNothing);
      expect(find.text('Alpha Cafe · BB-AAA11111'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    },
  );

  for (final scenario in ['expired', 'reassigned']) {
    testWidgets(
      'blocks acting on $scenario offer when opening localized alert',
      (tester) async {
        final expiresAt = DateTime.now()
            .toUtc()
            .add(const Duration(minutes: 2))
            .toIso8601String();
        var serverCleared = false;

        await _start(tester, (request) async {
          if (request.url.path == '/api/v1/auth/native-login') {
            return _json({
              ..._driverAccount(language: 'ar'),
              'token': 'token-ar',
            });
          }
          if (request.url.path == '/api/v1/delivery/driver') {
            return _json({
              'grant_id': 20,
              'mode': 'platform',
              'enabled': true,
              'available': true,
              'eligible': true,
              'trips': serverCleared
                  ? []
                  : [
                      {
                        'offer_id': 'offer-x',
                        'reference': 'BB-CCC22222',
                        'restaurant': 'مقهى ألفا',
                        'order_status': 'ready',
                        'status': 'offered',
                        'expires_at': expiresAt,
                      },
                    ],
            });
          }
          if (request.url.path == '/api/v1/delivery/alerts') {
            expect(request.url.queryParameters['locale'], 'ar');
            if (serverCleared) return _json({'alerts': []});
            return _json({
              'alerts': [
                {
                  'id': 'trip-offer:offer-x',
                  'kind': 'trip_offer',
                  'offer_id': 'offer-x',
                  'reference': 'BB-CCC22222',
                  'restaurant': 'مقهى ألفا',
                  'title': 'عرض رحلة BB-CCC22222',
                  'message': 'عرض رحلة من مقهى ألفا للطلب BB-CCC22222.',
                  'order_status': 'ready',
                  'status': 'offered',
                  'expires_at': expiresAt,
                  'created_at': expiresAt,
                },
              ],
            });
          }
          if (request.url.path == '/api/v1/delivery/alerts/open') {
            serverCleared = true;
            return scenario == 'expired'
                ? _json({
                    'error': 'offer_expired',
                    'reason': 'expired',
                    'status': 'expired',
                    'actionable': false,
                  }, 409)
                : _json({
                    'error': 'offer_unavailable',
                    'reason': 'released',
                    'status': 'released',
                    'actionable': false,
                  }, 409);
          }
          return _json({'error': 'not_found'}, 404);
        });

        await _signIn(tester);
        expect(find.text('عرض رحلة BB-CCC22222'), findsOneWidget);
        await tester.tap(find.text('فتح العرض'));
        await tester.pumpAndSettle();

        expect(find.text('عرض رحلة BB-CCC22222'), findsNothing);
        expect(find.text('مقهى ألفا · BB-CCC22222'), findsNothing);
        expect(find.text('قبول'), findsNothing);
        expect(
          find.textContaining(
            scenario == 'expired' ? 'انتهت صلاحية' : 'أُعيد تعيين',
          ),
          findsOneWidget,
        );
        await tester.pumpWidget(const SizedBox());
      },
    );
  }

  testWidgets(
    'keeps queue refresh usable when alert delivery fails or is delayed',
    (tester) async {
      final expiresAt = DateTime.now()
          .toUtc()
          .add(const Duration(minutes: 2))
          .toIso8601String();
      var failAlerts = true;

      await _start(tester, (request) async {
        if (request.url.path == '/api/v1/auth/native-login') {
          return _json({..._driverAccount(), 'token': 'token-a'});
        }
        if (request.url.path == '/api/v1/delivery/driver') {
          return _json({
            'grant_id': 20,
            'mode': 'platform',
            'enabled': true,
            'available': true,
            'eligible': true,
            'trips': [
              {
                'offer_id': 'offer-live',
                'reference': 'BB-LIVE0001',
                'restaurant': 'Live Cafe',
                'order_status': 'ready',
                'status': 'offered',
                'expires_at': expiresAt,
              },
            ],
          });
        }
        if (request.url.path == '/api/v1/delivery/alerts') {
          if (failAlerts) return _json({'error': 'unavailable'}, 503);
          return _json({
            'alerts': [
              {
                'id': 'trip-offer:offer-live',
                'kind': 'trip_offer',
                'offer_id': 'offer-live',
                'reference': 'BB-LIVE0001',
                'restaurant': 'Live Cafe',
                'title': 'Trip offer BB-LIVE0001',
                'message': 'Trip offer from Live Cafe for order BB-LIVE0001.',
                'order_status': 'ready',
                'status': 'offered',
                'expires_at': expiresAt,
                'created_at': expiresAt,
              },
            ],
          });
        }
        return _json({'error': 'not_found'}, 404);
      });

      await _signIn(tester);
      expect(find.textContaining('Alerts delayed'), findsOneWidget);
      expect(find.text('Live Cafe · BB-LIVE0001'), findsOneWidget);
      expect(find.text('Refresh'), findsOneWidget);

      failAlerts = false;
      await tester.ensureVisible(find.text('Refresh'));
      await tester.tap(find.text('Refresh'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Alerts delayed'), findsNothing);
      expect(find.text('Trip offer BB-LIVE0001'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    },
  );
}

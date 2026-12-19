import 'dart:convert';

import 'package:bloombite/features/delivery/destination_screen.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/main.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

Future<void> tap(WidgetTester tester, String label) async {
  final target = find.text(label).first;
  await tester.ensureVisible(target);
  await tester.pumpAndSettle();
  await tester.tap(target);
  await tester.pumpAndSettle();
}

Future<void> fill(WidgetTester tester, String label, String value) async {
  final field = find.widgetWithText(TextField, label);
  await tester.ensureVisible(field);
  await tester.enterText(field, value);
  await tester.pumpAndSettle();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'a guest reviews a corrected pin and confirms without location access',
    (tester) async {
      final requests = <http.Request>[];
      final session = CustomerSession(
        client: MockClient((request) async {
          requests.add(request);
          return http.Response(
            jsonEncode({
              'destination': {
                ...(jsonDecode(request.body) as Map<String, dynamic>),
                'confirmation': 'proof',
              },
            }),
            200,
          );
        }),
      );
      await tester.pumpWidget(BloomBiteApp(english: true, session: session));
      await tester.pumpAndSettle();
      await tap(tester, 'Account');
      await tap(tester, 'Delivery address');
      await fill(tester, 'Street address', '8 Olive Street');
      await fill(tester, 'Entrance directions', 'Blue gate');
      await fill(tester, 'Latitude', '31.55');
      await fill(tester, 'Longitude', '34.41');
      await tap(tester, 'Review destination');
      expect(find.text('31.550000, 34.410000'), findsOneWidget);
      await tap(tester, 'Edit');
      await fill(tester, 'Latitude', '31.51');
      await tap(tester, 'Review destination');
      expect(find.text('31.510000, 34.410000'), findsOneWidget);
      expect(requests, isEmpty);
      await tap(tester, 'Confirm destination');
      expect(find.text('Destination confirmed'), findsOneWidget);
      expect(requests.single.method, 'POST');
      expect(requests.single.url.path, '/api/v1/delivery/confirm');
      expect(jsonDecode(requests.single.body), {
        'address': '8 Olive Street',
        'instructions': 'Blue gate',
        'latitude': '31.510000',
        'longitude': '34.410000',
      });
      await tap(tester, 'Done');
      await tap(tester, 'Delivery address');
      expect(find.text('Blue gate'), findsOneWidget);
      expect(find.text('Destination confirmed'), findsOneWidget);
      await tap(tester, 'Edit');
      await tap(tester, 'Review destination');
      expect(find.text('Destination confirmed'), findsNothing);
      await tap(tester, 'Confirm destination');
      expect(find.text('Destination confirmed'), findsOneWidget);
      expect(requests, hasLength(2));
      expect(requests.last.body, requests.first.body);
      await tap(tester, 'Edit');
      await fill(tester, 'Longitude', '34.42');
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tap(tester, 'Delivery address');
      expect(find.text('Destination confirmed'), findsNothing);
    },
  );

  testWidgets('pin correction survives invalid entry and a temporary outage', (
    tester,
  ) async {
    final attempts = <Map<String, dynamic>>[];
    final session = CustomerSession(
      client: MockClient((request) async {
        attempts.add(jsonDecode(request.body) as Map<String, dynamic>);
        if (attempts.length == 1) return http.Response('Service down', 503);
        return http.Response(
          jsonEncode({
            'destination': {...attempts.last, 'confirmation': 'proof'},
          }),
          200,
        );
      }),
    );
    await tester.pumpWidget(BloomBiteApp(english: true, session: session));
    await tester.pumpAndSettle();
    await tap(tester, 'Set destination');
    await fill(tester, 'Street address', '88 Olive Street');
    await fill(tester, 'Latitude', '91');
    await fill(tester, 'Longitude', '34');
    await tap(tester, 'Review destination');
    expect(find.textContaining('Use latitude'), findsOneWidget);
    expect(attempts, isEmpty);
    await fill(tester, 'Latitude', '31');
    final grid = find.bySemanticsLabel('Move delivery pin');
    await tester.ensureVisible(grid);
    await tester.pumpAndSettle();
    await tester.tapAt(tester.getCenter(grid) + const Offset(30, 0));
    await tester.pumpAndSettle();
    await tap(tester, 'Review destination');
    await tap(tester, 'Confirm destination');
    expect(find.textContaining('Could not confirm'), findsOneWidget);
    expect(find.text('88 Olive Street'), findsOneWidget);
    expect(
      double.parse(attempts.single['longitude'] as String),
      greaterThan(34),
    );
    await tap(tester, 'Retry');
    expect(attempts.last, attempts.first);
    expect(find.text('Destination confirmed'), findsOneWidget);
  });

  testWidgets(
    'a replacement map lets the customer move a pin closer to a road',
    (tester) async {
      final attempts = <AccountData>[];
      final session = CustomerSession(
        client: MockClient((request) async {
          attempts.add(jsonDecode(request.body) as AccountData);
          if (attempts.length == 1) {
            return http.Response('{"error":"unroutable_point"}', 400);
          }
          return http.Response(
            jsonEncode({
              'destination': {...attempts.last, 'confirmation': 'proof'},
            }),
            200,
          );
        }),
      );
      addTearDown(session.dispose);
      await tester.pumpWidget(
        MaterialApp(
          home: DestinationScreen(
            session: session,
            mapBuilder:
                ({required latitude, required longitude, required onPlace}) =>
                    TextButton(
                      onPressed: () =>
                          onPlace(latitude == null ? 31.52 : 31.53, 34.45),
                      child: Text(
                        latitude == null ? 'Place pin' : 'Move to road',
                      ),
                    ),
          ),
        ),
      );
      await fill(tester, 'Street address', '12 Pine Street');
      await tap(tester, 'Place pin');
      await tap(tester, 'Review destination');
      expect(find.text('31.520000, 34.450000'), findsOneWidget);
      await tap(tester, 'Confirm destination');
      expect(find.textContaining('accessible road'), findsOneWidget);
      await tap(tester, 'Edit');
      await tap(tester, 'Move to road');
      await tap(tester, 'Review destination');
      expect(find.text('31.530000, 34.450000'), findsOneWidget);
      await tap(tester, 'Confirm destination');
      expect(attempts.last['latitude'], '31.530000');
      expect(find.text('Destination confirmed'), findsOneWidget);
    },
  );
}

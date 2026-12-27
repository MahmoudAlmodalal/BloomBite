import 'dart:convert';

import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/main.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'destination_test.dart' show fill, tap;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets('location is explicit and denial leaves the manual form usable', (
    tester,
  ) async {
    var requests = 0;
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      const MethodChannel('bloombite/location'),
      (call) async {
        requests++;
        throw PlatformException(code: 'denied');
      },
    );
    final session = CustomerSession(
      client: MockClient((request) async {
        expect(request.url.path, '/api/v1/delivery/confirm');
        return http.Response(
          jsonEncode({
            'destination': {
              ...(jsonDecode(request.body) as AccountData),
              'confirmation': 'confirmed',
            },
          }),
          200,
        );
      }),
    );
    await tester.pumpWidget(BloomBiteApp(english: true, session: session));
    await tester.pumpAndSettle();
    await tap(tester, 'Set destination');
    expect(find.textContaining('Location is optional'), findsOneWidget);
    await fill(tester, 'Street address', 'Apple Lane');
    expect(requests, 0);
    await tap(tester, 'Use current location');
    expect(requests, 1);
    expect(find.textContaining('Place the pin manually'), findsOneWidget);
    await fill(tester, 'Latitude', '32');
    await fill(tester, 'Longitude', '35');
    await tap(tester, 'Review destination');
    await tap(tester, 'Confirm destination');
    expect(find.text('Destination confirmed'), findsOneWidget);
    expect(session.destination.value?.address, 'Apple Lane');
    expect(requests, 1);
  });

  testWidgets('the customer can correct a device pin before review', (
    tester,
  ) async {
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      const MethodChannel('bloombite/location'),
      (call) async => [31.5, 34.4],
    );
    final session = CustomerSession();
    await tester.pumpWidget(BloomBiteApp(english: true, session: session));
    await tester.pumpAndSettle();
    await tap(tester, 'Set destination');
    await fill(tester, 'Street address', 'Apple Lane');
    await tap(tester, 'Use current location');
    expect(find.text('31.500000'), findsOneWidget);
    await fill(tester, 'Latitude', '31.501');
    await tap(tester, 'Review destination');
    expect(find.text('31.501000, 34.400000'), findsOneWidget);
    expect(session.destination.value, isNull);
  });

  testWidgets(
    'lookup retries the same street, then lets the customer select and correct a match',
    (tester) async {
      final requests = <http.Request>[];
      final session = CustomerSession(
        client: MockClient((request) async {
          requests.add(request);
          if (request.url.path == '/api/v1/delivery/confirm') {
            return http.Response(
              jsonEncode({
                'destination': {
                  ...(jsonDecode(request.body) as AccountData),
                  'confirmation': 'confirmed',
                },
              }),
              200,
            );
          }
          if (requests.length == 1) throw http.ClientException('Offline');
          return http.Response(
            jsonEncode({
              'results': [
                {
                  'label': '1 Olive Street',
                  'latitude': '31.50',
                  'longitude': '34.40',
                },
                {
                  'label': '2 Olive Street',
                  'latitude': '31.55',
                  'longitude': '34.42',
                },
              ],
            }),
            200,
          );
        }),
      );
      await tester.pumpWidget(BloomBiteApp(english: true, session: session));
      await tester.pumpAndSettle();
      await tap(tester, 'Set destination');
      await fill(tester, 'Street address', 'Olive Street');
      expect(requests, isEmpty);
      await tap(tester, 'Search address');
      expect(find.text('Olive Street'), findsOneWidget);
      expect(find.textContaining('Search unavailable'), findsOneWidget);
      await tap(tester, 'Retry search');
      for (final request in requests) {
        expect(request.url.path, '/api/v1/delivery/search');
        expect(request.url.query, isEmpty);
        expect(jsonDecode(request.body), {'query': 'Olive Street'});
      }
      expect(requests.length, 2);
      expect(find.text('1 Olive Street'), findsOneWidget);
      expect(find.text('2 Olive Street'), findsOneWidget);
      expect(session.destination.value, isNull);
      await tap(tester, '2 Olive Street');
      await fill(tester, 'Longitude', '34.425');
      await tap(tester, 'Review destination');
      expect(find.text('31.550000, 34.425000'), findsOneWidget);
      await tap(tester, 'Confirm destination');
      expect(session.destination.value?.address, '2 Olive Street');
      expect(session.destination.value?.longitude, '34.425000');
    },
  );
}

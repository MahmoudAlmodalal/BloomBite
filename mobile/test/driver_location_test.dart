import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/identity/customer_session.dart';
import 'package:flutter/services.dart';
import 'package:bloombite/main_driver.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

import 'driver_test.dart' show account, reply, signIn;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final links = <Uri>[];
  var active = true;
  final uploads = <AccountData>[];
  var requests = 0;
  Object? fix;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    links.clear();
    active = true;
    requests = 0;
    fix = null;
    uploads.clear();
  });

  Future<void> start(WidgetTester tester, {Future<void>? refresh}) async {
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      const MethodChannel('bloombite/location'),
      (call) async {
        if (call.method == 'cancel') return null;
        expect(call.method, 'position');
        requests++;
        return fix;
      },
    );
    final client = MockClient((request) async {
      if (request.url.path.endsWith('native-login')) {
        return reply({...account, 'token': 'driver-token'});
      }
      if (request.url.path.endsWith('delivery/complete')) {
        active = false;
        return reply({'status': 'delivered'});
      }
      if (request.method == 'POST') {
        expect(request.url.path, '/api/v1/delivery/location');
        expect(request.headers['Authorization'], 'Bearer driver-token');
        uploads.add(jsonDecode(request.body) as AccountData);
        return reply({'recorded_at': uploads.last['recorded_at']});
      }
      if (!active) await refresh;
      return reply({
        'grant_id': 2,
        'mode': 'platform',
        'enabled': true,
        'available': true,
        'eligible': true,
        'trips': [
          if (active)
            {
              'offer_id': 'active-offer',
              'reference': 'BB-123',
              'restaurant': 'Cafe',
              'order_status': 'out_for_delivery',
              'status': 'picked_up',
              'prepaid': true,
              'attempt': 2,
              'destination': {
                'address': '50 Main Street',
                'instructions': 'Ring twice',
                'latitude': '31.5',
                'longitude': '35.1',
              },
            },
        ],
      });
    });
    await tester.pumpWidget(
      DriverApp(
        session: CustomerSession(driver: true, client: client),
        openMap: (uri) async {
          links.add(uri);
          return true;
        },
      ),
    );
    await tester.pumpAndSettle();
    await signIn(tester);
  }

  testWidgets('GPS opt-in and denial preserve delivery controls', (
    tester,
  ) async {
    await start(tester);
    expect(requests, 0);
    expect(find.textContaining('The customer can see'), findsOneWidget);
    await tester.tap(find.text('Share location'));
    await tester.pumpAndSettle();
    expect(requests, 1);
    expect(uploads, isEmpty);
    expect(find.textContaining('Location unavailable'), findsOneWidget);
    expect(find.text('Confirm delivery'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('send only fresh fixes, stop on demand and assignment loss', (
    tester,
  ) async {
    await start(tester);
    final now = DateTime.now().toUtc().millisecondsSinceEpoch;
    fix = [31.1, 35.2, now - 90000];
    await tester.tap(find.text('Share location'));
    await tester.pumpAndSettle();
    expect(uploads, isEmpty);
    fix = [31.1, 35.2, now];
    await tester.tap(find.text('Share location'));
    await tester.pumpAndSettle();
    expect(uploads.single, {
      'grant_id': 2,
      'offer_id': 'active-offer',
      'attempt': 2,
      'latitude': 31.1,
      'longitude': 35.2,
      'recorded_at': DateTime.fromMillisecondsSinceEpoch(
        now,
        isUtc: true,
      ).toIso8601String(),
    });
    await tester.pump(const Duration(seconds: 15));
    await tester.pumpAndSettle();
    expect(requests, 3);
    await tester.tap(find.text('Stop sharing'));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 30));
    await tester.pumpAndSettle();
    expect(requests, 3);
    await tester.tap(find.text('Share location'));
    await tester.pumpAndSettle();
    active = false;
    await tester.ensureVisible(find.text('Refresh'));
    await tester.tap(find.text('Refresh'));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 30));
    await tester.pumpAndSettle();
    expect(requests, 4);
    expect(find.text('Stop sharing'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('delivery clears GPS and address before the next shift loads', (
    tester,
  ) async {
    final refresh = Completer<void>();
    await start(tester, refresh: refresh.future);
    fix = [31.1, 35.2, DateTime.now().millisecondsSinceEpoch];
    await tester.tap(find.text('Share location'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '111111');
    await tester.pumpAndSettle();
    final confirm = find.text('Confirm delivery');
    await tester.ensureVisible(confirm);
    await tester.tap(confirm);
    await tester.pump();
    await tester.pump(const Duration(seconds: 16));
    expect(active, isFalse);
    expect(find.text('50 Main Street'), findsNothing);
    expect(requests, 1);
    refresh.complete();
    await tester.pumpAndSettle();
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('backgrounding discards a pending fix even after resume', (
    tester,
  ) async {
    final delayed = Completer<Object?>();
    fix = delayed.future;
    await start(tester);
    await tester.tap(find.text('Share location'));
    await tester.pumpAndSettle();
    expect(requests, 1);
    for (final state in [
      AppLifecycleState.inactive,
      AppLifecycleState.hidden,
      AppLifecycleState.paused,
      AppLifecycleState.hidden,
      AppLifecycleState.inactive,
      AppLifecycleState.resumed,
    ]) {
      tester.binding.handleAppLifecycleStateChanged(state);
      await tester.pump();
    }
    await tester.pumpAndSettle();
    delayed.complete([31.1, 35.2, DateTime.now().millisecondsSinceEpoch]);
    await tester.pump(const Duration(seconds: 20));
    await tester.pumpAndSettle();
    expect(requests, 1);
    expect(uploads, isEmpty);
    expect(find.text('Share location'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('only active delivery shows the destination and opens its pin', (
    tester,
  ) async {
    await start(tester);
    expect(find.text('50 Main Street'), findsOneWidget);
    expect(find.text('Ring twice'), findsOneWidget);
    await tester.tap(find.text('Delivery directions'));
    await tester.pumpAndSettle();
    expect(links.single.queryParameters, {
      'api': '1',
      'destination': '31.5,35.1',
    });
    active = false;
    await tester.pump(const Duration(seconds: 30));
    await tester.pumpAndSettle();
    expect(find.text('Delivery directions'), findsNothing);
    expect(find.text('50 Main Street'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });
}

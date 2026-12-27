import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/features/identity/customer_screen.dart';
import 'package:bloombite/main.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

const AccountData account = {
  'id': 1,
  'name': 'Ada',
  'email': 'ada@example.org',
  'language': 'en',
  'theme': 'dark',
  'phone': '',
  'has_photo': false,
  'grant_id': 1,
  'grants': [
    {'id': 1, 'role': 'customer'},
  ],
};
http.Response reply(Object body, [int status = 200]) =>
    http.Response(jsonEncode(body), status);
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  for (final action in ['reset', 'suspend']) {
    test(
      '$action invalidates concurrent devices and rejects re-entry',
      () async {
        var revoked = false;
        var issued = 0;
        final service = MockClient((request) async {
          final path = request.url.pathSegments.last;
          if (path == 'native-login' && !revoked) {
            return reply({...account, 'token': 'device-${++issued}'});
          }
          if (path == 'reset') {
            if (revoked) return reply({'error': 'invalid'}, 400);
            revoked = true;
            return reply({'ok': true});
          }
          if (revoked) return reply({'error': 'unauthorized'}, 401);
          return reply(account);
        });
        final devices = [
          CustomerSession(client: service),
          CustomerSession(client: service),
        ];
        for (final device in devices) {
          await device.login('ada@example.org', 'old password');
        }
        if (action == 'reset') {
          final recovery = CustomerSession(client: service);
          const data = {
            'email': 'ada@example.org',
            'code': '123456',
            'password': 'new password',
          };
          await recovery.challenge('reset', data);
          await expectLater(
            recovery.challenge('reset', data),
            throwsA(isA<AccountError>()),
          );
        } else {
          revoked = true;
        }
        for (final device in devices) {
          await device.restore();
          expect(device.user, isNull);
          await expectLater(
            device.login('ada@example.org', 'old password'),
            throwsA(isA<AccountError>()),
          );
          expect(device.user, isNull);
        }
      },
    );
  }

  test('a rejected photo preserves the previous upload across relaunch and stays private', () async {
    var hasPhoto = false;
    var other = false;
    final service = MockClient((request) async {
      final path = request.url.pathSegments.last;
      if (path == 'photo') {
        if (other) return reply({'error': 'not_found'}, 404);
        return http.Response.bytes([255, 216, 255], 200);
      }
      if (path == 'profile') {
        expect(
          request.headers['content-type'],
          startsWith('multipart/form-data'),
        );
        if (hasPhoto) return reply({'error': 'invalid_photo'}, 400);
        hasPhoto = true;
      }
      return reply({
        ...account,
        'id': other ? 2 : 1,
        'has_photo': hasPhoto && !other,
        if (path == 'native-login') 'token': 'token',
      });
    });
    final first = CustomerSession(client: service);
    await first.login('ada@example.org', 'password');
    http.MultipartFile upload(List<int> bytes) => http.MultipartFile.fromBytes(
      'photo',
      bytes,
      filename: 'profile.jpg',
      contentType: http.MediaType('image', 'jpeg'),
    );
    await first.save({}, photo: upload([255, 216, 255]));
    await expectLater(
      first.save({}, photo: upload([1])),
      throwsA(isA<AccountError>()),
    );
    final next = CustomerSession(client: service);
    await next.restore();
    expect(next.user?.hasPhoto, isTrue);
    expect(await next.photo(), [255, 216, 255]);
    await next.logout();
    other = true;
    await next.login('another@example.org', 'password');
    expect(next.user?.hasPhoto, isFalse);
    await expectLater(next.photo(), throwsA(isA<AccountError>()));
  });

  test('relaunch checks expiry on server and late saves cannot repopulate a new account', () async {
    var current = account;
    var revoked = false;
    final lateSave = Completer<http.Response>();
    final client = MockClient((request) async {
      if (request.url.path.endsWith('native-login')) {
        return reply({...current, 'token': 'credential'});
      }
      expect(request.headers['Authorization'], 'Bearer credential');
      if (revoked) return reply({'error': 'invalid'}, 401);
      if (request.url.path.endsWith('profile')) return lateSave.future;
      return reply(current);
    });
    final first = CustomerSession(client: client);
    await first.login('ada@example.org', 'pass');
    final session = CustomerSession(client: client);
    await session.restore();
    expect(session.user?.name, 'Ada');
    final response = session.save({'name': 'stale'});
    await session.logout();
    current = {...account, 'id': 2, 'name': 'Ali'};
    await session.login('ali@example.org', 'pass');
    lateSave.complete(reply({...account, 'name': 'stale'}));
    await expectLater(response, throwsA(isA<AccountError>()));
    expect(session.user?.name, 'Ali');
    revoked = true;
    await session.restore();
    expect(session.user, isNull);
    revoked = false;
    final next = CustomerSession(client: client);
    await next.restore();
    expect(next.user, isNull);
  });

  test(
    'browser uses cookie and CSRF flow without native credentials',
    () async {
      final session = CustomerSession(
        web: true,
        client: MockClient((request) async {
          expect(request.headers.containsKey('Authorization'), isFalse);
          if (request.url.path.endsWith('csrf')) {
            return reply({'csrfToken': 'proof'});
          }
          expect(request.headers['X-CSRFToken'], 'proof');
          if (request.url.path.endsWith('profile')) {
            expect(request.headers['X-Identity-ID'], '1');
            return reply({'error': 'unauthorized'}, 401);
          }
          expect(request.url.path, '/api/v1/auth/login');
          return reply(account);
        }),
      );
      await session.login('ada@example.org', 'pass');
      expect(session.user?.id, 1);
      await expectLater(
        session.save({'name': 'new'}),
        throwsA(isA<AccountError>()),
      );
      expect(session.user, isNull);
    },
  );
  Future<void> tap(WidgetTester tester, String label) async {
    await tester.pumpAndSettle();
    final target = find.text(label).first;
    await tester.ensureVisible(target);
    await tester.pumpAndSettle();
    await tester.tap(target);
    await tester.pumpAndSettle();
  }

  testWidgets(
    'web account changes drop the previous form and recheck the cookie',
    (tester) async {
      final changes = StreamController<void>.broadcast(sync: true);
      addTearDown(changes.close);
      AccountData? remote = account;
      final session = CustomerSession(
        web: true,
        changes: changes.stream,
        client: MockClient((_) async {
          if (remote == null) return reply({'error': 'unauthorized'}, 401);
          return reply(remote);
        }),
      );
      await tester.pumpWidget(BloomBiteApp(english: true, session: session));
      await tap(tester, 'Account');
      expect(find.text('ada@example.org'), findsOneWidget);
      await tester.enterText(find.byType(TextField).first, 'Pending edit');
      remote = {...account, 'name': 'Server name', 'phone': '12345678'};
      await session.restore();
      await tester.pumpAndSettle();
      expect(find.text('Pending edit'), findsOneWidget);
      expect(find.text('12345678'), findsOneWidget);
      remote = {...account, 'id': 2, 'email': 'other@example.org'};
      changes.add(null);
      expect(session.user, isNull);
      await tester.pumpAndSettle();
      expect(find.byType(CustomerScreen, skipOffstage: false), findsNothing);
      await tap(tester, 'Account');
      expect(find.text('other@example.org'), findsOneWidget);
      expect(find.text('Pending edit'), findsNothing);
      remote = null;
      changes.add(null);
      await tester.pumpAndSettle();
      expect(find.byType(CustomerScreen, skipOffstage: false), findsNothing);
      expect(session.user, isNull);
    },
  );

  testWidgets('resume hides private details until the session check finishes', (
    tester,
  ) async {
    final check = Completer<http.Response>();
    var suspended = false;
    final session = CustomerSession(
      web: true,
      client: MockClient((_) async {
        if (suspended) return check.future;
        return reply(account);
      }),
    );
    await tester.pumpWidget(BloomBiteApp(english: true, session: session));
    await tap(tester, 'Account');
    expect(find.text('ada@example.org'), findsOneWidget);
    suspended = true;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    expect(find.text('ada@example.org'), findsNothing);
    check.complete(reply({'error': 'unauthorized'}, 401));
    await tester.pumpAndSettle();
    expect(find.byType(CustomerScreen, skipOffstage: false), findsNothing);
    expect(session.user, isNull);
  });

  for (final registering in [true, false]) {
    testWidgets(
      '${registering ? 'register' : 'recover'} handles expiry, throttling, replacement, replay and success',
      (tester) async {
        var attempts = 0;
        final calls = <String>[];
        final session = CustomerSession(
          client: MockClient((request) async {
            final path = request.url.pathSegments.last;
            calls.add(path);
            expect(request.headers['X-BloomBite-Native'], '1');
            if (path == 'verify' || path == 'reset') {
              attempts++;
              if (attempts == 1) return reply({'error': 'expired'}, 400);
              if (attempts == 2) return reply({'error': 'throttled'}, 429);
              if (attempts == 3) return reply({'error': 'invalid'}, 400);
            }
            return reply({'ok': true});
          }),
        );
        await tester.pumpWidget(
          MaterialApp(home: CustomerScreen(session: session)),
        );
        await tap(tester, registering ? 'Create account' : 'Forgot password?');
        await tester.enterText(find.byType(TextField).first, 'ada@example.org');
        if (registering) {
          await tester.enterText(
            find.byType(TextField).last,
            'StrongPassword23',
          );
        }
        await tap(tester, registering ? 'Create account' : 'Send reset code');
        final action = registering ? 'Verify email' : 'Reset password';
        await tester.enterText(find.byType(TextField).first, '123456');
        await tap(tester, action);
        expect(find.textContaining('Code expired'), findsOneWidget);
        await tap(tester, 'Resend code');
        await tester.enterText(find.byType(TextField).first, '987654');
        await tester.enterText(find.byType(TextField).last, 'StrongPassword23');
        await tap(tester, action);
        expect(find.textContaining('Too many'), findsOneWidget);
        await tap(tester, action);
        expect(find.textContaining('Check the details'), findsOneWidget);
        await tap(tester, action);
        expect(find.text('Sign in'), findsOneWidget);
        expect(calls[2], registering ? 'resend' : 'recover');
      },
    );
  }

  testWidgets('checkout resumes after successful login', (tester) async {
    final session = CustomerSession(
      client: MockClient(
        (_) async => reply({...account, 'token': 'credential'}),
      ),
    );
    await tester.pumpWidget(
      MaterialApp(
        home: CustomerScreen(
          session: session,
          destination: (_) => const Text('Checkout'),
        ),
      ),
    );
    expect(find.text('Checkout'), findsNothing);
    await tap(tester, 'Sign in');
    expect(find.text('Checkout'), findsOneWidget);
  });

  testWidgets('a staff-only session cannot continue a customer checkout', (
    tester,
  ) async {
    final session = CustomerSession(
      client: MockClient(
        (_) async => reply({
          ...account,
          'grant_id': null,
          'grants': [],
          'token': 'credential',
        }),
      ),
    );
    await tester.pumpWidget(
      MaterialApp(
        home: CustomerScreen(
          session: session,
          destination: (_) => const Text('Checkout'),
        ),
      ),
    );
    await tap(tester, 'Sign in');
    expect(find.text('Checkout'), findsNothing);
    expect(find.text('Sign out'), findsOneWidget);
  });

  for (final termination in ['sign out', 'suspend', 'close']) {
    testWidgets(
      'profile, retry preferences and clear private history after $termination',
      (tester) async {
        var fail = true;
        var suspended = false;
        var current = account;
        var closed = false;
        final session = CustomerSession(
          client: MockClient((request) async {
            final path = request.url.pathSegments.last;
            if (suspended) return reply({'error': 'unauthorized'}, 401);
            if (path == 'native-login') {
              return reply({...current, 'token': 'credential'});
            }
            if (path == 'profile') {
              if (fail) {
                fail = false;
                return reply({'error': 'retry'}, 409);
              }
              current = {
                ...current,
                ...Map<String, String>.from(jsonDecode(request.body)),
              };
            }
            if (path == 'close') {
              if (jsonDecode(request.body)['password'] != 'strong') {
                return reply({'error': 'invalid_password'}, 400);
              }
              closed = true;
              return reply({'ok': true});
            }
            return reply(current);
          }),
        );
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(BloomBiteApp(english: true, session: session));
        await tester.pumpAndSettle();
        await tap(tester, 'Account');
        await tap(tester, 'Sign in');
        expect(find.text('ada@example.org'), findsOneWidget);
        await tap(tester, 'Dark mode');
        expect(find.textContaining('Could not complete'), findsOneWidget);
        expect(session.user?.theme, 'dark');
        await tap(tester, 'Dark mode');
        expect(session.user?.theme, 'light');
        await tap(tester, 'English');
        expect(find.text('حفظ الملف'), findsOneWidget);
        await tap(tester, 'الوضع الداكن');
        expect(session.user?.theme, 'dark');
        await tap(tester, 'English');
        await tester.enterText(find.byType(TextField).first, 'New name');
        await tap(tester, 'Save profile');
        expect(session.user?.name, 'New name');
        if (termination == 'close') {
          await tap(tester, 'Request account closure');
          expect(find.textContaining('email remains reserved'), findsOneWidget);
          await tap(tester, 'Cancel');
          expect(closed, isFalse);
          await tap(tester, 'Request account closure');
          await tap(tester, 'Confirm closure');
          expect(closed, isFalse);
          expect(find.textContaining('Closure confirmed'), findsNothing);
          await tester.enterText(find.byType(TextField), 'strong');
          await tap(tester, 'Confirm closure');
          expect(closed, isTrue);
        } else if (termination == 'suspend') {
          suspended = true;
          await tap(tester, 'Save profile');
        } else {
          await tap(tester, 'Sign out');
        }
        expect(session.user, isNull);
        expect(
          find.textContaining('Closure confirmed'),
          termination == 'close' ? findsOneWidget : findsNothing,
        );
        if (termination == 'close') {
          await tester.tap(find.byTooltip('Close'));
          await tester.pumpAndSettle();
        }
        expect(find.byType(CustomerScreen, skipOffstage: false), findsNothing);
        await tap(tester, 'Account');
        expect(find.text('Sign in'), findsOneWidget);
        expect(find.text('New name'), findsNothing);
      },
    );
  }
}

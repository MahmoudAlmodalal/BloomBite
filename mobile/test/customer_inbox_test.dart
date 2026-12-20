import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/identity/customer_screen.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/features/orders/customer_inbox.dart';
import 'package:bloombite/features/orders/customer_inbox_screen.dart';
import 'package:bloombite/features/orders/live_order_detail_screen.dart';
import 'package:bloombite/features/orders/live_orders_screen.dart';
import 'package:bloombite/main.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

import 'checkout_quote_test.dart' show reply;
import 'identity_test.dart' show account;
import 'live_orders_test.dart' show detailedOrderJson, wrap;

AccountData inboxEntryJson({
  required String id,
  String kind = 'order_accepted',
  String message = 'Order BB-A1B2C3D4 was accepted.',
  String? orderId = '11111111-1111-4111-8111-111111111111',
  String? caseReference,
  bool read = false,
  String createdAt = '2026-12-20T10:00:00+00:00',
}) => {
  'id': id,
  'kind': kind,
  'message': message,
  'order_id': orderId,
  'case_reference': caseReference,
  'read': read,
  'created_at': createdAt,
};

Future<CustomerSession> sessionFor(
  AccountData user,
  Future<http.Response> Function(http.Request) handler,
) async {
  final session = CustomerSession(
    client: MockClient((request) async {
      if (request.url.path.endsWith('/native-login')) {
        return reply({...user, 'token': 'tok-${user['id']}'});
      }
      if (request.url.path.endsWith('/auth/session')) {
        return reply(user);
      }
      return handler(request);
    }),
  );
  await session.login(user['email'] as String, 'pass');
  return session;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets('case alerts recheck ownership on every open', (tester) async {
    var allowed = true;
    final session = await sessionFor(account, (request) async {
      if (request.url.path.endsWith('/inbox')) {
        return reply({
          'entries': [
            inboxEntryJson(
              id: 'evt',
              kind: 'case_updated',
              orderId: null,
              caseReference: 'SC-12345678',
              message: 'New case update',
            ),
          ],
        });
      }
      expect(request.url.path, '/api/v1/account/support/cases');
      expect(request.url.queryParameters['reference'], 'SC-12345678');
      return allowed
          ? reply({
              'reference': 'SC-12345678',
              'messages': [
                {'body': 'Replacement arranged'},
              ],
            })
          : reply({'error': 'case_not_found'}, 404);
    });
    await tester.pumpWidget(wrap(CustomerInboxScreen(session: session)));
    await tester.pumpAndSettle();
    await tester.tap(find.text('View case'));
    await tester.pumpAndSettle();
    expect(find.text('Replacement arranged'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    allowed = false;
    await tester.tap(find.text('View case'));
    await tester.pumpAndSettle();
    expect(find.text('Replacement arranged'), findsNothing);
    expect(find.text('Case unavailable'), findsOneWidget);
  });

  test(
    'loads localized inbox, deduplicates entries, and drops delayed responses',
    () async {
      final calls = <Uri>[];
      final firstLoad = Completer<http.Response>();
      var callCount = 0;

      final session = await sessionFor(account, (request) async {
        calls.add(request.url);
        callCount++;
        if (callCount == 1) return firstLoad.future;
        return reply({
          'entries': [
            inboxEntryJson(
              id: 'evt-2',
              kind: 'order_rejected',
              message: 'تم رفض الطلب',
              read: false,
            ),
            inboxEntryJson(
              id: 'evt-2',
              kind: 'order_rejected',
              message: 'تم رفض الطلب',
              read: true,
            ),
          ],
        });
      });
      addTearDown(session.dispose);

      final controller = CustomerInboxController(session: session);
      addTearDown(controller.dispose);

      final staleFuture = controller.load(locale: 'en', filter: InboxFilter.all);
      final freshFuture = controller.load(
        locale: 'ar',
        filter: InboxFilter.unread,
      );
      await freshFuture;

      firstLoad.complete(
        reply({
          'entries': [
            inboxEntryJson(id: 'evt-stale', message: 'Stale English alert'),
          ],
        }),
      );
      await staleFuture;

      expect(calls[0].path, '/api/v1/account/inbox');
      expect(calls[0].queryParameters, {'locale': 'en', 'filter': 'all'});
      expect(calls[1].queryParameters, {'locale': 'ar', 'filter': 'unread'});
      expect(controller.entries, hasLength(1));
      expect(controller.entries.single.id, 'evt-2');
      expect(controller.entries.single.read, isTrue);
      expect(controller.entries.single.message, 'تم رفض الطلب');
    },
  );

  test(
    'markRead posts id once, keeps unread on failure, resists stale loads, and removes from unread view',
    () async {
      final readCompleter = Completer<http.Response>();
      final readBodies = <AccountData>[];
      var readAttempts = 0;
      var failRead = true;
      final delayedLoad = Completer<http.Response>();
      var loadCalls = 0;

      final session = await sessionFor(account, (request) async {
        if (request.url.path == '/api/v1/account/inbox/read') {
          expect(request.method, 'POST');
          readAttempts++;
          readBodies.add(jsonDecode(request.body) as AccountData);
          if (failRead) return reply({'error': 'server_error'}, 500);
          return readCompleter.future;
        }
        loadCalls++;
        if (loadCalls == 2) return delayedLoad.future;
        return reply({
          'entries': [
            inboxEntryJson(id: 'evt-1', read: false),
            inboxEntryJson(id: 'evt-2', read: false),
          ],
        });
      });
      addTearDown(session.dispose);

      final controller = CustomerInboxController(session: session);
      addTearDown(controller.dispose);

      await controller.load(locale: 'en', filter: InboxFilter.unread);
      expect(controller.entries.map((e) => e.id), ['evt-1', 'evt-2']);

      // Failed mark-read leaves entry unread and reports error.
      final failed = await controller.markRead('evt-1');
      expect(failed, isFalse);
      expect(controller.entries.first.read, isFalse);
      expect(controller.markReadErrorId, 'evt-1');
      expect(controller.markReadError, isNotNull);

      // Start a slow load BEFORE mark-read confirms, then issue duplicate markRead calls.
      failRead = false;
      final preMutationLoad = controller.load(
        locale: 'en',
        filter: InboxFilter.unread,
      );
      final firstRead = controller.markRead('evt-1');
      final dupRead = controller.markRead('evt-1');
      await Future<void>.delayed(Duration.zero);
      expect(readAttempts, 2); // 1 failed + 1 in-flight (duplicate suppressed)

      readCompleter.complete(reply({'id': 'evt-1', 'read': true}));
      expect(await firstRead, isTrue);
      expect(await dupRead, isFalse);
      expect(readBodies.last, {'id': 'evt-1'});
      expect(controller.markReadError, isNull);
      expect(controller.entries.map((e) => e.id), ['evt-2']);

      // Delayed pre-mutation load resolves with old unread evt-1 and must be ignored.
      delayedLoad.complete(
        reply({
          'entries': [
            inboxEntryJson(id: 'evt-1', read: false),
            inboxEntryJson(id: 'evt-2', read: false),
          ],
        }),
      );
      await preMutationLoad;
      expect(controller.entries.map((e) => e.id), ['evt-2']);
      expect(controller.loading, isFalse);
    },
  );

  test(
    'markRead returning read:false keeps entry unread and marks error',
    () async {
      final session = await sessionFor(account, (request) async {
        if (request.url.path == '/api/v1/account/inbox/read') {
          return reply({'id': 'evt-1', 'read': false});
        }
        return reply({
          'entries': [inboxEntryJson(id: 'evt-1', read: false)],
        });
      });
      addTearDown(session.dispose);

      final controller = CustomerInboxController(session: session);
      addTearDown(controller.dispose);

      await controller.load(locale: 'en', filter: InboxFilter.all);
      expect(await controller.markRead('evt-1'), isFalse);
      expect(controller.entries.single.read, isFalse);
      expect(controller.markReadErrorId, 'evt-1');
    },
  );

  test(
    'denied inbox read or load (403) clears private entries immediately',
    () async {
      var deny = false;
      final session = await sessionFor(account, (request) async {
        if (deny) return reply({'error': 'forbidden'}, 403);
        return reply({
          'entries': [inboxEntryJson(id: 'evt-1', message: 'Secret alert')],
        });
      });
      addTearDown(session.dispose);

      final controller = CustomerInboxController(session: session);
      addTearDown(controller.dispose);

      await controller.load(locale: 'en', filter: InboxFilter.all);
      expect(controller.entries, hasLength(1));

      deny = true;
      await controller.load(locale: 'en', filter: InboxFilter.all);
      expect(controller.entries, isEmpty);
      expect(controller.authenticated, isFalse);
      expect(controller.error?.code, anyOf('forbidden', 'unauthorized'));
    },
  );

  testWidgets(
    'inbox screen renders English and Arabic entries, filters, deduplicates, recovers delayed events, and persists read state',
    (tester) async {
      final readIds = <String>{};
      final queries = <Map<String, String>>[];
      var hasDelayed = false;
      var failRefresh = false;
      var failMarkRead = false;

      final session = await sessionFor(account, (request) async {
        if (request.url.path == '/api/v1/account/inbox/read') {
          if (failMarkRead) return reply({'error': 'server_error'}, 500);
          final body = jsonDecode(request.body) as AccountData;
          final id = body['id'] as String;
          readIds.add(id);
          return reply({'id': id, 'read': true});
        }
        if (request.url.path == '/api/v1/account/inbox') {
          queries.add(request.url.queryParameters);
          if (failRefresh) throw http.ClientException('offline');
          final filter = request.url.queryParameters['filter'] ?? 'all';
          final locale = request.url.queryParameters['locale'] ?? 'en';
          final all = [
            inboxEntryJson(
              id: 'evt-accept',
              kind: 'order_accepted',
              message: locale == 'ar'
                  ? 'تم قبول طلبك BB-1'
                  : 'Your order BB-1 was accepted.',
              read: readIds.contains('evt-accept'),
            ),
            inboxEntryJson(
              id: 'evt-accept',
              kind: 'order_accepted',
              message: locale == 'ar'
                  ? 'تم قبول طلبك BB-1'
                  : 'Your order BB-1 was accepted.',
              read: readIds.contains('evt-accept'),
            ),
            inboxEntryJson(
              id: 'evt-refund-req',
              kind: 'refund_requested',
              message: locale == 'ar'
                  ? 'طلب الاسترداد قيد المراجعة.'
                  : 'Refund request is under review.',
              orderId: null,
              caseReference: 'CASE-904',
              read: readIds.contains('evt-refund-req'),
            ),
            if (hasDelayed)
              inboxEntryJson(
                id: 'evt-delivered',
                kind: 'order_delivered',
                message: locale == 'ar'
                    ? 'تم توصيل طلبك BB-1'
                    : 'Your order BB-1 was delivered.',
                read: readIds.contains('evt-delivered'),
              ),
          ];
          final filtered = filter == 'unread'
              ? all.where((e) => e['read'] == false).toList()
              : all;
          return reply({'entries': filtered});
        }
        return reply({'error': 'not_found'}, 404);
      });
      addTearDown(session.dispose);

      await tester.pumpWidget(wrap(CustomerInboxScreen(session: session)));
      await tester.pumpAndSettle();

      // Deduplicated single acceptance card + pending refund case (no "returned" claim).
      expect(find.text('Your order BB-1 was accepted.'), findsOneWidget);
      expect(find.text('Refund request is under review.'), findsOneWidget);
      expect(find.text('Refund request pending'), findsOneWidget);
      expect(find.textContaining('CASE-904'), findsOneWidget);
      expect(find.textContaining('returned'), findsNothing);
      expect(find.text('Sample notifications'), findsNothing);

      // Failed mark-read leaves entry unread and surfaces retry banner.
      failMarkRead = true;
      await tester.tap(find.widgetWithText(OutlinedButton, 'Mark read').first);
      await tester.pumpAndSettle();
      expect(readIds, isEmpty);
      expect(find.textContaining('Could not mark update as read'), findsOneWidget);

      // Successful mark-read persists across filter switch and refresh.
      failMarkRead = false;
      await tester.tap(find.widgetWithText(OutlinedButton, 'Mark read').first);
      await tester.pumpAndSettle();
      expect(readIds, {'evt-accept'});

      await tester.tap(find.widgetWithText(ChoiceChip, 'Unread'));
      await tester.pumpAndSettle();
      expect(find.text('Your order BB-1 was accepted.'), findsNothing);
      expect(find.text('Refund request is under review.'), findsOneWidget);

      // Offline refresh keeps confirmed entries with warning, then reconnect delivers missed entry.
      failRefresh = true;
      await tester.tap(find.byTooltip('Refresh'));
      await tester.pumpAndSettle();
      expect(find.text('Refund request is under review.'), findsOneWidget);
      expect(
        find.textContaining('Showing last confirmed updates'),
        findsOneWidget,
      );

      failRefresh = false;
      hasDelayed = true;
      await tester.tap(find.byTooltip('Refresh'));
      await tester.pumpAndSettle();
      expect(find.text('Your order BB-1 was delivered.'), findsOneWidget);
      expect(
        find.textContaining('Showing last confirmed updates'),
        findsNothing,
      );

      // Reopen in Arabic locale: requests Arabic inbox and shows persisted read state.
      await tester.pumpWidget(
        wrap(
          CustomerInboxScreen(key: const ValueKey('ar'), session: session),
          locale: const Locale('ar'),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('تم قبول طلبك BB-1'), findsOneWidget);
      expect(find.text('تم توصيل طلبك BB-1'), findsOneWidget);
      expect(find.text('طلب الاسترداد قيد المراجعة.'), findsOneWidget);
      expect(find.widgetWithText(Chip, 'مقروء'), findsOneWidget);
      expect(find.widgetWithText(Chip, 'غير مقروء'), findsNWidgets(2));
      expect(queries.last, {'locale': 'ar', 'filter': 'all'});
    },
  );

  testWidgets(
    'inbox screen shows empty and error states without demo fallback and clears on account switch',
    (tester) async {
      final userB = {
        ...account,
        'id': 2,
        'email': 'grace@example.org',
        'name': 'Grace',
      };
      var currentUser = account;
      var empty = true;
      var serverFail = false;

      final client = MockClient((request) async {
        if (request.url.path.endsWith('/native-login')) {
          final body = jsonDecode(request.body) as AccountData;
          currentUser = body['email'] == userB['email'] ? userB : account;
          return reply({...currentUser, 'token': 'tok-${currentUser['id']}'});
        }
        if (request.url.path.endsWith('/auth/logout')) {
          return reply({'ok': true});
        }
        if (request.url.path.endsWith('/auth/session')) {
          return reply(currentUser);
        }
        if (request.url.path == '/api/v1/account/inbox') {
          if (serverFail) return reply({'error': 'server_error'}, 500);
          if (empty) return reply({'entries': []});
          if (currentUser['id'] == 1) {
            return reply({
              'entries': [
                inboxEntryJson(id: 'a-1', message: 'Alice private alert'),
              ],
            });
          }
          return reply({
            'entries': [
              inboxEntryJson(id: 'b-1', message: 'Grace private alert'),
            ],
          });
        }
        return reply({'error': 'not_found'}, 404);
      });
      final session = CustomerSession(client: client);
      addTearDown(session.dispose);
      await session.login('ada@example.org', 'pass');

      await tester.pumpWidget(wrap(CustomerInboxScreen(session: session)));
      await tester.pumpAndSettle();
      expect(find.text('No updates yet'), findsOneWidget);
      expect(find.text('Sample notifications'), findsNothing);
      expect(find.text('Track my orders'), findsOneWidget);

      serverFail = true;
      await tester.tap(find.byTooltip('Refresh'));
      await tester.pumpAndSettle();
      expect(find.text('Could not load inbox'), findsOneWidget);
      expect(find.text('Sample notifications'), findsNothing);
      expect(find.text('Track my orders'), findsOneWidget);

      serverFail = false;
      empty = false;
      await tester.tap(find.text('Retry'));
      await tester.pumpAndSettle();
      expect(find.text('Alice private alert'), findsOneWidget);

      // Logout clears User A entries; login as User B shows only User B entries.
      await session.logout();
      await tester.pumpAndSettle();
      expect(find.text('Alice private alert'), findsNothing);
      expect(find.text('Sign in to view your inbox.'), findsOneWidget);

      await session.login('grace@example.org', 'pass');
      await tester.pumpAndSettle();
      expect(find.text('Alice private alert'), findsNothing);
      expect(find.text('Grace private alert'), findsOneWidget);
    },
  );

  testWidgets(
    'order deep link redirects signed-out user to sign-in then fetches current order status',
    (tester) async {
      const orderId = '11111111-1111-4111-8111-111111111111';
      var orderFetches = 0;
      var authenticated = false;

      final session = CustomerSession(
        client: MockClient((request) async {
          if (request.url.path.endsWith('/native-login')) {
            authenticated = true;
            return reply({...account, 'token': 'tok-1'});
          }
          if (request.url.path.endsWith('/auth/session')) {
            return authenticated
                ? reply(account)
                : reply({'error': 'unauthorized'}, 401);
          }
          if (request.url.path == '/api/v1/account/orders/$orderId') {
            orderFetches++;
            return reply(
              detailedOrderJson(
                id: orderId,
                reference: 'BB-DEEP123',
                orderStatus: 'delivered',
                deliveryStatus: 'delivered',
                paymentStatus: 'refunded',
              ),
            );
          }
          return reply({'error': 'not_found'}, 404);
        }),
      );
      await tester.pumpWidget(
        BloomBiteApp(
          english: true,
          session: session,
          initialRoute: '/orders/$orderId',
        ),
      );
      await tester.pumpAndSettle();

      // Signed out: sign-in form shown, order endpoint NOT hit yet.
      expect(orderFetches, 0);
      expect(find.widgetWithText(FilledButton, 'Sign in'), findsOneWidget);
      expect(find.text('BB-DEEP123'), findsNothing);

      final fields = find.byType(TextField);
      await tester.enterText(fields.at(0), 'ada@example.org');
      await tester.enterText(fields.at(1), 'secret');
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await tester.pumpAndSettle();

      expect(orderFetches, 1);
      expect(find.text('BB-DEEP123'), findsOneWidget);
      expect(find.text('Delivered'), findsWidgets);
      expect(find.text('Refunded'), findsOneWidget);
    },
  );

  testWidgets(
    'inbox deep link with unread filter gates on auth and opens unread entries',
    (tester) async {
      final queries = <Map<String, String>>[];
      var authenticated = false;

      final session = CustomerSession(
        client: MockClient((request) async {
          if (request.url.path.endsWith('/native-login')) {
            authenticated = true;
            return reply({...account, 'token': 'tok-1'});
          }
          if (request.url.path.endsWith('/auth/session')) {
            return authenticated
                ? reply(account)
                : reply({'error': 'unauthorized'}, 401);
          }
          if (request.url.path == '/api/v1/account/inbox') {
            queries.add(request.url.queryParameters);
            return reply({
              'entries': [
                inboxEntryJson(
                  id: 'evt-u1',
                  kind: 'order_picked_up',
                  message: 'Picked up alert',
                  read: false,
                ),
              ],
            });
          }
          return reply({'error': 'not_found'}, 404);
        }),
      );
      await tester.pumpWidget(
        BloomBiteApp(
          english: true,
          session: session,
          initialRoute: '/inbox?filter=unread',
        ),
      );
      await tester.pumpAndSettle();

      expect(queries, isEmpty);
      expect(find.widgetWithText(FilledButton, 'Sign in'), findsOneWidget);

      final fields = find.byType(TextField);
      await tester.enterText(fields.at(0), 'ada@example.org');
      await tester.enterText(fields.at(1), 'secret');
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await tester.pumpAndSettle();

      expect(queries.last, {'locale': 'en', 'filter': 'unread'});
      expect(find.text('Picked up alert'), findsOneWidget);
    },
  );

  testWidgets(
    'opening acceptance, rejection, pickup, delivery, and refund alerts reaches live order status',
    (tester) async {
      final alertCases = [
        ('evt-a', 'order_accepted', '11111111-1111-4111-8111-111111111101', 'BB-ACC', 'preparing', 'pending', 'paid'),
        ('evt-r', 'order_rejected', '11111111-1111-4111-8111-111111111102', 'BB-REJ', 'rejected', 'cancelled', 'voided'),
        ('evt-p', 'order_picked_up', '11111111-1111-4111-8111-111111111103', 'BB-PCK', 'out_for_delivery', 'picked_up', 'paid'),
        ('evt-d', 'order_delivered', '11111111-1111-4111-8111-111111111104', 'BB-DEL', 'delivered', 'delivered', 'paid'),
        ('evt-f', 'refund_confirmed', '11111111-1111-4111-8111-111111111105', 'BB-REF', 'cancelled', 'cancelled', 'refunded'),
      ];
      final fetchedIds = <String>[];

      final session = await sessionFor(account, (request) async {
        if (request.url.path == '/api/v1/account/inbox') {
          return reply({
            'entries': [
              for (final item in alertCases)
                inboxEntryJson(
                  id: item.$1,
                  kind: item.$2,
                  orderId: item.$3,
                  message: 'Alert for ${item.$4}',
                ),
            ],
          });
        }
        for (final item in alertCases) {
          if (request.url.path == '/api/v1/account/orders/${item.$3}') {
            fetchedIds.add(item.$3);
            return reply(
              detailedOrderJson(
                id: item.$3,
                reference: item.$4,
                orderStatus: item.$5,
                deliveryStatus: item.$6,
                paymentStatus: item.$7,
              ),
            );
          }
        }
        return reply({'error': 'order_not_found'}, 404);
      });

      await tester.pumpWidget(BloomBiteApp(english: true, session: session));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('Notifications'));
      await tester.pumpAndSettle();

      for (final item in alertCases) {
        final label = find.text('Alert for ${item.$4}');
        await tester.scrollUntilVisible(
          label,
          200,
          scrollable: find.byType(Scrollable).first,
        );
        final card = find.ancestor(of: label, matching: find.byType(Card));
        final button = find.descendant(
          of: card,
          matching: find.widgetWithText(FilledButton, 'Open order'),
        );
        await tester.ensureVisible(button);
        await tester.tap(button);
        await tester.pumpAndSettle();
        expect(find.text(item.$4), findsOneWidget);
        await tester.pageBack();
        await tester.pumpAndSettle();
      }

      expect(fetchedIds, [for (final item in alertCases) item.$3]);
    },
  );

  testWidgets(
    'stale and malformed order deep links disclose no foreign details and offer orders/inbox fallback',
    (tester) async {
      final session = await sessionFor(account, (request) async {
        if (request.url.path == '/api/v1/account/inbox') {
          return reply({'entries': []});
        }
        if (request.url.path == '/api/v1/account/orders') {
          return reply({'orders': [], 'scope': 'all'});
        }
        return reply({'error': 'order_not_found'}, 404);
      });

      await tester.pumpWidget(
        BloomBiteApp(
          english: true,
          session: session,
          initialRoute: '/en/orders/99999999-9999-4999-8999-999999999999',
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Order not found'), findsOneWidget);
      expect(find.text('Italiano'), findsNothing);
      expect(find.text('258741'), findsNothing);
      expect(find.text('View my orders'), findsOneWidget);
      expect(find.text('Open inbox'), findsOneWidget);

      await tester.tap(find.text('Open inbox'));
      await tester.pumpAndSettle();
      expect(find.byType(CustomerInboxScreen), findsOneWidget);

      // Malformed deep link with extra segments also lands safely.
      final session2 = await sessionFor(account, (request) async {
        if (request.url.path == '/api/v1/account/orders') {
          return reply({'orders': [], 'scope': 'all'});
        }
        return reply({'error': 'order_not_found'}, 404);
      });
      await tester.pumpWidget(
        BloomBiteApp(
          key: const ValueKey('malformed'),
          english: true,
          session: session2,
          initialRoute: '/orders/bad/extra',
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Order not found'), findsOneWidget);
      await tester.tap(find.text('View my orders'));
      await tester.pumpAndSettle();
      expect(find.byType(LiveOrdersScreen), findsOneWidget);
    },
  );

  testWidgets(
    'LiveOrderDetailScreen clears foreign details and rechecks authorization on account switch',
    (tester) async {
      const orderId = '11111111-1111-4111-8111-111111111111';
      final userB = {
        ...account,
        'id': 2,
        'email': 'grace@example.org',
        'name': 'Grace',
      };
      var currentUser = account;
      final session = CustomerSession(
        client: MockClient((request) async {
          if (request.url.path.endsWith('/native-login')) {
            final body = jsonDecode(request.body) as AccountData;
            currentUser = body['email'] == userB['email'] ? userB : account;
            return reply({...currentUser, 'token': 'tok-${currentUser['id']}'});
          }
          if (request.url.path.endsWith('/auth/logout')) {
            return reply({'ok': true});
          }
          if (request.url.path == '/api/v1/account/orders/$orderId') {
            if (currentUser['id'] == 1) {
              return reply(
                detailedOrderJson(id: orderId, reference: 'BB-ALICE111'),
              );
            }
            return reply({'error': 'order_not_found'}, 404);
          }
          return reply({'error': 'not_found'}, 404);
        }),
      );
      addTearDown(session.dispose);
      await session.login('ada@example.org', 'pass');

      await tester.pumpWidget(
        wrap(LiveOrderDetailScreen(session: session, orderId: orderId)),
      );
      await tester.pumpAndSettle();
      expect(find.text('BB-ALICE111'), findsOneWidget);

      await session.logout();
      await tester.pumpAndSettle();
      expect(find.text('BB-ALICE111'), findsNothing);
      expect(find.text('Sign in to view this order.'), findsOneWidget);

      await session.login('grace@example.org', 'pass');
      await tester.pumpAndSettle();
      expect(find.text('BB-ALICE111'), findsNothing);
      expect(find.text('Order not found'), findsOneWidget);
    },
  );

  testWidgets(
    'standalone CustomerScreen redirects back to sign-in after 401 on inbox',
    (tester) async {
      var revoke = false;
      final session = await sessionFor(account, (request) async {
        if (request.url.path == '/api/v1/account/inbox') {
          if (revoke) return reply({'error': 'unauthorized'}, 401);
          return reply({
            'entries': [inboxEntryJson(id: 'e-1', message: 'Private msg')],
          });
        }
        return reply({'error': 'not_found'}, 404);
      });
      addTearDown(session.dispose);

      await tester.pumpWidget(
        wrap(
          CustomerScreen(
            session: session,
            destination: (_) => CustomerInboxScreen(session: session),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Private msg'), findsOneWidget);

      revoke = true;
      await tester.tap(find.byTooltip('Refresh'));
      await tester.pumpAndSettle();
      expect(find.text('Private msg'), findsNothing);
      expect(find.widgetWithText(FilledButton, 'Sign in'), findsOneWidget);
    },
  );
}

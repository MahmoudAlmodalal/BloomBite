import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:bloombite/features/commerce/checkout_quote_screen.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/features/orders/live_receipt_screen.dart';
import 'package:bloombite/features/orders/live_orders.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';
import 'package:material_ui/material_ui.dart';

// Flutter widget tests normally block network access. Limit the real client to
// this opt-in check against the disposable live Django server.
class _LiveHttp extends HttpOverrides {}

class _RecordedOrderAttempt {
  _RecordedOrderAttempt({
    required this.body,
    required this.statusCode,
    required this.reference,
    required this.replayed,
  });

  final AccountData body;
  final int statusCode;
  final String reference;
  final bool replayed;
}

/// Forwards every request to the live Django server, but drops the first
/// successful POST /api/v1/account/orders response to simulate a lost reply
/// after server commit so CheckoutQuoteScreen must replay the same key.
class _DropFirstOrderResponseClient extends http.BaseClient {
  _DropFirstOrderResponseClient(this._inner);

  final http.Client _inner;
  final List<_RecordedOrderAttempt> attempts = <_RecordedOrderAttempt>[];
  bool _droppedFirst = false;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final isPlaceOrder =
        request.method == 'POST' &&
        request.url.path == '/api/v1/account/orders';
    if (!isPlaceOrder) {
      return _inner.send(request);
    }

    final rawBody = request is http.Request ? request.body : '';
    final decodedBody = jsonDecode(rawBody) as AccountData;
    final streamed = await _inner.send(request);
    final response = await http.Response.fromStream(streamed);
    final payload = jsonDecode(utf8.decode(response.bodyBytes)) as AccountData;
    attempts.add(
      _RecordedOrderAttempt(
        body: decodedBody,
        statusCode: response.statusCode,
        reference: (payload['reference'] as String?) ?? '',
        replayed: payload['replayed'] == true,
      ),
    );

    if (!_droppedFirst &&
        response.statusCode >= 200 &&
        response.statusCode < 300) {
      _droppedFirst = true;
      throw TimeoutException('Simulated dropped response after commit');
    }

    return http.StreamedResponse(
      Stream<List<int>>.value(response.bodyBytes),
      response.statusCode,
      contentLength: response.contentLength,
      request: request,
      headers: response.headers,
      isRedirect: response.isRedirect,
      persistentConnection: response.persistentConnection,
      reasonPhrase: response.reasonPhrase,
    );
  }

  @override
  void close() => _inner.close();
}

Future<void> _pumpUntil(
  WidgetTester tester,
  bool Function() condition, {
  Duration timeout = const Duration(seconds: 20),
}) async {
  final deadline = DateTime.now().add(timeout);
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump();
    if (condition()) return;
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
  }
  await tester.pump();
  expect(condition(), isTrue, reason: 'Timed out waiting for live UI state');
}

void main() {
  final enabled = Platform.environment['BB_LIVE_ORDER'] == '1';
  final electronic = Platform.environment['BB_LIVE_PAYMENT'] == '1';
  final method = Platform.environment['BB_METHOD'];
  if (!enabled) return;

  const origin = 'http://127.0.0.1:3211';
  const email = 'quote@example.test';
  final password = Platform.environment['BB02_PASSWORD'] ?? '';
  if (password.isEmpty) {
    throw StateError('BB02_PASSWORD is required');
  }

  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  testWidgets(
    'live Flutter checkout drops first order reply and replays same key',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(750, 1600));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final innerClient = (await tester.runAsync(
        () async => IOClient(_LiveHttp().createHttpClient(null)),
      ))!;
      final client = _DropFirstOrderResponseClient(innerClient);
      final session = CustomerSession(
        client: client,
        web: false,
        origin: origin,
      );
      addTearDown(session.dispose);

      late String restaurantId;
      late int cartRevision;

      await tester.runAsync(
        () => HttpOverrides.runWithHttpOverrides(() async {
          await session.login(email, password);
          final cart = await session.customerRequest('account/cart');
          cartRevision = cart['revision'] as int;
          final lines = (cart['lines'] as List).cast<AccountData>();
          restaurantId = lines.single['restaurant_id'] as String;
          expect(
            lines,
            isNotEmpty,
            reason: 'Expected Playwright prepareOrder(page) to seed live cart',
          );
        }, _LiveHttp()),
      );

      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('en'),
          supportedLocales: const [Locale('ar'), Locale('en')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: CheckoutQuoteScreen(
            session: session,
            restaurantId: restaurantId,
            revision: cartRevision,
          ),
        ),
      );

      final reviewBtn = find.widgetWithText(FilledButton, 'Review quote');
      await _pumpUntil(tester, () {
        if (reviewBtn.evaluate().isEmpty) return false;
        return tester.widget<FilledButton>(reviewBtn).onPressed != null;
      });

      await tester.ensureVisible(reviewBtn);
      await tester.tap(reviewBtn);

      final notesField = find.byKey(const ValueKey('order-notes-field'));
      final placeBtn = find.widgetWithText(OutlinedButton, 'Place order');
      await _pumpUntil(tester, () {
        if (notesField.evaluate().isEmpty || placeBtn.evaluate().isEmpty) {
          return false;
        }
        return tester.widget<OutlinedButton>(placeBtn).onPressed != null;
      });

      if (electronic) {
        final choice = find.widgetWithText(
          ChoiceChip,
          'Electronic (awaiting payment)',
        );
        await tester.ensureVisible(choice);
        await tester.tap(choice);
        await tester.pump();
        if (method != null) {
          final option = find.text(
            method == 'save' ? 'Save this payment method' : '•••• 4242',
          );
          await tester.ensureVisible(option);
          await tester.tap(option);
          await tester.pump();
        }
      }
      final uniqueNote =
          'flutter-live-${DateTime.now().microsecondsSinceEpoch}';
      await tester.ensureVisible(notesField);
      await tester.enterText(notesField, uniqueNote);
      await tester.pump();

      // Attempt 1: server commits order, client drops the response.
      await tester.ensureVisible(placeBtn);
      await tester.tap(placeBtn);
      await _pumpUntil(tester, () {
        return client.attempts.length == 1 &&
            find.textContaining('retry').evaluate().isNotEmpty;
      });

      expect(find.byType(LiveReceiptScreen), findsNothing);
      final first = client.attempts[0];
      expect(first.statusCode, anyOf(200, 201));
      expect(first.reference, isNotEmpty);
      expect(first.body['notes'], uniqueNote);
      final submissionKey = first.body['submission_key'] as String;
      expect(submissionKey, isNotEmpty);

      // Attempt 2: retry must replay the exact same submission_key and quote_id.
      await _pumpUntil(tester, () {
        return placeBtn.evaluate().isNotEmpty &&
            tester.widget<OutlinedButton>(placeBtn).onPressed != null;
      });
      await tester.ensureVisible(placeBtn);
      await tester.tap(placeBtn);
      await _pumpUntil(tester, () {
        return client.attempts.length == 2 &&
            find.byType(LiveReceiptScreen).evaluate().isNotEmpty;
      });

      final second = client.attempts[1];
      expect(second.statusCode, 200);
      expect(second.replayed, isTrue);
      expect(second.body['submission_key'], submissionKey);
      expect(second.body['quote_id'], first.body['quote_id']);
      expect(second.reference, first.reference);
      expect(find.text(first.reference), findsOneWidget);
      expect(
        find.descendant(
          of: find.byType(LiveReceiptScreen),
          matching: find.text(uniqueNote),
        ),
        findsOneWidget,
      );

      // Verify the customer's live order history contains exactly one order
      // with this reference.
      await tester.runAsync(
        () => HttpOverrides.runWithHttpOverrides(() async {
          final history = await session.customerRequest(
            'account/orders?scope=all',
          );
          final orders = (history['orders'] as List).cast<AccountData>();
          final matching = orders
              .where((order) => order['reference'] == first.reference)
              .toList();
          expect(matching, hasLength(1));
          if (electronic) {
            final orders = LiveOrdersRepository(session);
            final id = matching.single['id'] as String;
            final pending = await orders.getOrder(id);
            expect(pending.orderStatus, 'awaiting_payment');
            final hosted = session.paymentUri(pending.paymentUrl!);
            if (method != null) {
              if (method == 'save') {
                expect(first.body['save_method'], true);
              } else {
                expect(first.body['saved_method_id'], isNotEmpty);
              }
              await innerClient.post(hosted, body: {'action': 'approve'});
              expect((await orders.checkPayment(id)).paymentStatus, 'paid');
              final saved = (await SavedPaymentMethod.load(session))!.single;
              expect(saved.mask, '•••• 4242');
              if (method == 'reuse') {
                expect(first.body['saved_method_id'], saved.id);
                await session.removePaymentMethod(saved.id);
                expect(await SavedPaymentMethod.load(session), isEmpty);
              }
              return;
            }
            await innerClient.post(hosted, body: {'action': 'timeout'});
            expect(
              (await orders.checkPayment(id)).paymentStatus,
              'pending_payment',
            );
            await innerClient.post(hosted, body: {'action': 'decline'});
            expect((await orders.checkPayment(id)).paymentStatus, 'failed');
            final retries = await Future.wait([
              orders.checkPayment(id, method: 'electronic'),
              orders.checkPayment(id, method: 'electronic'),
            ]);
            final retry = retries.first;
            expect(retries.last.paymentUrl, retry.paymentUrl);
            final replacement = session.paymentUri(retry.paymentUrl!);
            expect(replacement, isNot(hosted));
            await innerClient.post(replacement, body: {'action': 'delay'});
            final resumed = await LiveOrdersRepository(session)
                .checkPayment(id);
            expect(resumed.paymentStatus, 'paid');
            expect(resumed.orderStatus, 'awaiting_acceptance');
            expect(resumed.reference, first.reference);
          }
        }, _LiveHttp()),
      );

      // Only the public reference crosses back to Playwright.
      stdout.writeln('BB_LIVE_ORDER_REF=${first.reference}');
    },
  );
}

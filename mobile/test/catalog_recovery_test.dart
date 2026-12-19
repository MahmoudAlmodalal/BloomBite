import 'dart:async';
import 'dart:convert';

import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/features/catalog/catalog_request.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

const restaurant = {
  'id': '3f286c13-92be-4504-91f7-819501cb6b84',
  'slug': 'olive-cafe',
  'name': {'en': 'Olive', 'ar': 'زيتون'},
  'description': {'en': 'Cafe', 'ar': 'مقهى'},
  'cover_url': null,
};

http.Response jsonResponse(Object body, [int status = 200]) => http.Response(
  jsonEncode(body),
  status,
  headers: {'content-type': 'application/json; charset=utf-8'},
);

Widget app(Widget child, {bool arabic = false, bool dark = false}) =>
    MaterialApp(
      theme: dark ? ThemeData.dark() : ThemeData.light(),
      home: Directionality(
        textDirection: arabic ? TextDirection.rtl : TextDirection.ltr,
        child: Scaffold(body: child),
      ),
    );

void main() {
  for (final menu in [false, true]) {
    testWidgets('offline ${menu ? 'menu' : 'list'} retries the current URL', (
      tester,
    ) async {
      final paths = <String>[];
      final repo = HttpCatalogRepository(
        origin: 'https://catalog.test',
        client: MockClient((request) async {
          paths.add(request.url.path);
          if (paths.length == 1) throw http.ClientException('Offline');
          if (request.url.path.endsWith('/availability')) {
            throw http.ClientException('Availability service offline');
          }
          return jsonResponse(
            menu
                ? {...restaurant, 'sections': []}
                : {
                    'items': [restaurant],
                  },
          );
        }),
      );
      await tester.pumpWidget(
        app(
          menu
              ? CatalogRequest(
                  load: () => repo.getMenu('olive-cafe'),
                  builder: (_, data) => Text(data.name.en),
                  onBack: () {},
                )
              : ListView(
                  children: [
                    CatalogRequest(
                      load: repo.listRestaurants,
                      builder: (_, data) => Text(data.single.name.en),
                    ),
                  ],
                ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(find.text('Olive'), findsOneWidget);
      final path = '/api/v1/restaurants${menu ? '/olive-cafe' : ''}';
      expect(paths, [
        path,
        path,
        if (menu) '/api/v1/restaurants/${restaurant['id']}/availability',
      ]);
    });
  }

  for (final (status, code) in [
    (400, 'invalid_slug'),
    (404, 'restaurant_not_found'),
  ]) {
    testWidgets('$code leads back to restaurants', (tester) async {
      final repo = HttpCatalogRepository(
        origin: 'https://catalog.test',
        client: MockClient(
          (_) async => jsonResponse({
            'error': {'code': code, 'request_id': restaurant['id']},
          }, status),
        ),
      );
      var returned = false;
      await tester.pumpWidget(
        app(
          CatalogRequest(
            load: () => repo.getMenu('saved'),
            builder: (_, data) => Text(data.name.en),
            onBack: () => returned = true,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Try again'), findsNothing);
      await tester.tap(find.text('Back to restaurants'));
      expect(returned, isTrue);
    });
  }

  testWidgets('gateway and malformed responses remain retryable', (
    tester,
  ) async {
    final failures = [
      http.Response('<html>Missing</html>', 404),
      jsonResponse({}, 503),
      jsonResponse(restaurant),
    ];
    final attempts = failures.length;
    final repo = HttpCatalogRepository(
      origin: 'https://catalog.test',
      client: MockClient((_) async => failures.removeAt(0)),
    );
    await tester.pumpWidget(
      app(
        CatalogRequest(
          load: () => repo.getMenu('olive-cafe'),
          builder: (_, data) => Text(data.name.en),
          onBack: () {},
        ),
      ),
    );
    await tester.pumpAndSettle();
    for (var attempt = 1; attempt < attempts; attempt++) {
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
    }
    expect(failures, isEmpty);
    expect(find.text('Try again'), findsOneWidget);
    expect(find.text('Olive'), findsNothing);
    expect(find.text('Back to restaurants'), findsNothing);
  });

  for (final fails in [true, false]) {
    testWidgets(
      'late ${fails ? 'error' : 'success'} after switching, retrying and leaving',
      (tester) async {
        final first = Completer<String>();
        final last = Completer<String>();
        Widget page(String slug, Future<String> Function() load) => app(
          CatalogRequest(
            key: ValueKey(slug),
            load: load,
            builder: (_, name) => Text(name),
          ),
        );
        void finish(Completer<String> pending) {
          if (fails) {
            pending.completeError(TimeoutException('Slow restaurant'));
          } else {
            pending.complete('Old menu');
          }
        }

        await tester.pumpWidget(page('first', () => first.future));
        expect(find.byType(CircularProgressIndicator), findsOneWidget);
        var offline = true;
        await tester.pumpWidget(
          page('olive-cafe', () async {
            if (offline) throw http.ClientException('Offline');
            return 'Olive';
          }),
        );
        await tester.pumpAndSettle();
        offline = false;
        await tester.tap(find.text('Try again'));
        await tester.pumpAndSettle();
        expect(find.text('Olive'), findsOneWidget);
        finish(first);
        await tester.pumpAndSettle();
        expect(find.text('Olive'), findsOneWidget);
        expect(find.text('Try again'), findsNothing);

        await tester.pumpWidget(page('last', () => last.future));
        await tester.pumpWidget(app(const Text('Restaurants')));
        finish(last);
        await tester.pumpAndSettle();
        expect(find.text('Restaurants'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  }

  for (final arabic in [true, false]) {
    for (final dark in [true, false]) {
      testWidgets('recovery matrix arabic=$arabic dark=$dark', (tester) async {
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);
        for (final size in const [
          Size(280, 653),
          Size(320, 568),
          Size(390, 844),
          Size(667, 375),
          Size(768, 1024),
          Size(1024, 768),
          Size(1440, 900),
          Size(2560, 1440),
        ]) {
          tester.view.physicalSize = size;
          var online = false;
          await tester.pumpWidget(
            app(
              CatalogRequest<String>(
                key: ValueKey(size),
                load: () async {
                  if (!online) throw TimeoutException('Offline');
                  throw const CatalogUnavailable();
                },
                builder: (_, value) => Text(value),
                onBack: () {},
              ),
              arabic: arabic,
              dark: dark,
            ),
          );
          await tester.pumpAndSettle();
          online = true;
          await tester.tap(find.text(arabic ? 'إعادة المحاولة' : 'Try again'));
          await tester.pumpAndSettle();
          expect(
            find
                .text(arabic ? 'العودة إلى المطاعم' : 'Back to restaurants')
                .hitTestable(),
            findsOneWidget,
          );
          expect(tester.takeException(), isNull, reason: '$size');
        }
      });
    }
  }
}

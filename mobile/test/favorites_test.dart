import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

import 'package:bloombite/features/favorites/favorite_button.dart';
import 'package:bloombite/features/favorites/favorites_controller.dart';
import 'package:bloombite/features/favorites/live_favorites_screen.dart';
import 'package:bloombite/features/identity/customer_session.dart';

const _restaurantId = '11111111-1111-4111-8111-111111111111';
const _productId = '22222222-2222-4222-8222-222222222222';

Map<String, dynamic> _restaurantTarget() => {
  'type': 'restaurant',
  'id': _restaurantId,
  'slug': 'zaatar-house',
  'name': {'ar': 'بيت الزعتر', 'en': 'Zaatar House'},
  'description': {'ar': 'مخبوزات طازجة', 'en': 'Fresh bakery'},
  'image_url': 'https://cdn.example.test/zaatar.jpg',
  'availability': {'open': true, 'paused': false},
};

Map<String, dynamic> _productTarget() => {
  'type': 'product',
  'id': _productId,
  'restaurant': {
    'id': _restaurantId,
    'slug': 'zaatar-house',
    'name': {'ar': 'بيت الزعتر', 'en': 'Zaatar House'},
  },
  'name': {'ar': 'مناقيش زعتر', 'en': 'Zaatar Manakeesh'},
  'description': {'ar': 'مخبوزة بالفرن', 'en': 'Oven baked'},
  'price': {'amount': '18.50', 'currency': 'ILS'},
  'image_url': null,
  'availability': {'open': true, 'paused': false, 'in_stock': true},
};

Map<String, dynamic> _sessionPayload({int id = 1}) => {
  'id': id,
  'email': 'nadia@example.test',
  'name': 'Nadia',
  'phone': '',
  'has_photo': false,
  'language': 'en',
  'theme': 'light',
  'grant_id': 10,
  'grants': [
    {'id': 10, 'role': 'customer'},
  ],
};

Widget _app(Widget child, {Locale locale = const Locale('en')}) =>
    MaterialApp(locale: locale, home: child);

http.Response _jsonResponse(Object body, [int status = 200]) => http.Response(
  jsonEncode(body),
  status,
  headers: {'content-type': 'application/json; charset=utf-8'},
);

Future<CustomerSession> _signedInSession(
  Future<http.Response> Function(http.Request request) handler,
) async {
  final client = MockClient((request) async {
    if (request.url.path == '/api/v1/auth/csrf') {
      return _jsonResponse({'csrfToken': 'tok'});
    }
    if (request.url.path == '/api/v1/auth/session') {
      return _jsonResponse(_sessionPayload());
    }
    return handler(request);
  });
  final session = CustomerSession(client: client, web: true);
  await session.restore();
  return session;
}

void main() {
  test(
    'refresh waits for an in-flight save without signing the user out',
    () async {
      final pending = Completer<http.Response>();
      final saved = {
        'favorites': [
          {
            'target_type': 'restaurant',
            'target_id': _restaurantId,
            'available': true,
            'target': _restaurantTarget(),
            'created_at': '2026-12-19T12:00:00Z',
          },
        ],
      };
      final session = await _signedInSession((request) async {
        if (request.method == 'POST') return pending.future;
        return _jsonResponse(pending.isCompleted ? saved : {'favorites': []});
      });
      final controller = FavoritesController(session: session);
      final save = controller.save('restaurant', _restaurantId);
      final refresh = controller.load();
      pending.complete(_jsonResponse(saved));
      expect(await save, FavoriteWriteResult.ok);
      await refresh;
      expect(controller.isSaved('restaurant', _restaurantId), isTrue);
      expect(controller.isBusy('restaurant', _restaurantId), isFalse);
      controller.dispose();
      session.dispose();
    },
  );
  test(
    'a failed save cannot undo a different save completed earlier',
    () async {
      final late = Completer<http.Response>();
      final session = await _signedInSession((request) async {
        if (request.body.contains(_restaurantId)) return late.future;
        return _jsonResponse({
          'favorites': [
            {
              'target_type': 'product',
              'target_id': _productId,
              'available': true,
              'target': _productTarget(),
              'created_at': '2026-12-19T12:00:00Z',
            },
          ],
        });
      });
      final controller = FavoritesController(session: session);
      final first = controller.save('restaurant', _restaurantId);
      await controller.save('product', _productId);
      late.complete(_jsonResponse({'error': 'failed'}, 500));
      expect(await first, FavoriteWriteResult.failed);
      expect(controller.isSaved('product', _productId), isTrue);
      expect(controller.isSaved('restaurant', _restaurantId), isFalse);
      controller.dispose();
      session.dispose();
    },
  );
  test('decodeFavorites rejects hidden entries that leak target details', () {
    expect(
      () => decodeFavorites({
        'favorites': [
          {
            'target_type': 'product',
            'target_id': _productId,
            'available': false,
            'target': _productTarget(),
            'created_at': '2026-12-19T12:00:00Z',
          },
        ],
      }),
      throwsFormatException,
    );
  });

  test('syncs restaurant and product favorites and clears on logout', () async {
    final rows = <Map<String, dynamic>>[
      {
        'target_type': 'restaurant',
        'target_id': _restaurantId,
        'available': true,
        'target': _restaurantTarget(),
        'created_at': '2026-12-19T12:00:00Z',
      },
      {
        'target_type': 'product',
        'target_id': _productId,
        'available': false,
        'target': null,
        'created_at': '2026-12-19T11:00:00Z',
      },
    ];

    final session = await _signedInSession((request) async {
      if (request.url.path == '/api/v1/auth/logout') {
        return http.Response('{}', 200);
      }
      if (request.method == 'POST') {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        if (body['action'] == 'remove') {
          rows.removeWhere((e) => e['target_id'] == body['target_id']);
        }
      }
      return _jsonResponse({'favorites': rows});
    });

    final controller = FavoritesController(session: session);
    await controller.load();
    expect(controller.items.length, 2);
    expect(controller.isSaved('restaurant', _restaurantId), isTrue);
    expect(controller.items[1].available, isFalse);
    expect(controller.items[1].target, isNull);

    // Unavailable entry remains removable.
    final removed = await controller.remove('product', _productId);
    expect(removed, FavoriteWriteResult.ok);
    expect(controller.items.length, 1);

    // Logout immediately clears prior account state.
    await session.logout();
    expect(controller.items, isEmpty);
    expect(controller.authenticated, isFalse);
  });

  test(
    'failed write restores previous saved state and exposes failure',
    () async {
      var shouldFail = true;
      final rows = <Map<String, dynamic>>[
        {
          'target_type': 'restaurant',
          'target_id': _restaurantId,
          'available': true,
          'target': _restaurantTarget(),
          'created_at': '2026-12-19T12:00:00Z',
        },
      ];

      final session = await _signedInSession((request) async {
        if (request.method == 'POST' && shouldFail) {
          return _jsonResponse({'error': 'server_error'}, 500);
        }
        if (request.method == 'POST') {
          rows.clear();
        }
        return _jsonResponse({'favorites': rows});
      });

      final controller = FavoritesController(session: session);
      await controller.load();
      expect(controller.isSaved('restaurant', _restaurantId), isTrue);

      final failed = await controller.remove('restaurant', _restaurantId);
      expect(failed, FavoriteWriteResult.failed);
      expect(controller.isSaved('restaurant', _restaurantId), isTrue);
      expect(controller.failureFor('restaurant', _restaurantId), isNotNull);

      shouldFail = false;
      final retried = await controller.remove('restaurant', _restaurantId);
      expect(retried, FavoriteWriteResult.ok);
      expect(controller.items, isEmpty);
      expect(controller.failureFor('restaurant', _restaurantId), isNull);
    },
  );

  testWidgets('guest tapping FavoriteButton triggers sign-in prompt callback', (
    tester,
  ) async {
    final session = CustomerSession(
      client: MockClient(
        (_) async => http.Response('{"error":"unauthorized"}', 401),
      ),
      web: true,
    );
    final controller = FavoritesController(session: session);
    var prompted = false;

    await tester.pumpWidget(
      _app(
        Scaffold(
          body: FavoriteButton(
            controller: controller,
            targetType: 'restaurant',
            targetId: _restaurantId,
            label: 'Zaatar House',
            onRequireSignIn: () => prompted = true,
          ),
        ),
      ),
    );
    await tester.tap(find.text('Save'));
    await tester.pump();
    expect(prompted, isTrue);
  });

  testWidgets(
    'LiveFavoritesScreen hides details for unavailable items and allows removal',
    (tester) async {
      final rows = <Map<String, dynamic>>[
        {
          'target_type': 'product',
          'target_id': _productId,
          'available': false,
          'target': null,
          'created_at': '2026-12-19T12:00:00Z',
        },
      ];
      final session = await _signedInSession((request) async {
        if (request.method == 'POST') rows.clear();
        return _jsonResponse({'favorites': rows});
      });
      final controller = FavoritesController(session: session);

      await tester.pumpWidget(
        _app(LiveFavoritesScreen(controller: controller)),
      );
      await tester.pumpAndSettle();

      expect(find.text('Unavailable dish'), findsOneWidget);
      expect(find.text('Zaatar Manakeesh'), findsNothing);
      await tester.tap(find.text('Remove'));
      await tester.pumpAndSettle();
      expect(find.text('No saved restaurants or dishes yet.'), findsOneWidget);
    },
  );
}

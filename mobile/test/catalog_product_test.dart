import 'dart:convert';

import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/main.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

const _restaurant = 'a8265288-42e9-4c3d-8dd2-0512ba50c4bd';
const _chicken = 'c6ca95d5-0332-4da3-9a9b-5347c602bff8';
const _spicy = 'c6ca95d5-0332-4da3-9a9b-5347c602bff9';
const _ramen = {'ar': 'رامن', 'en': 'Ramen'};
const _dish = {
  'id': _chicken,
  'name': {'ar': 'رامن الدجاج', 'en': 'Chicken Ramen'},
  'description': {'ar': 'مرق', 'en': 'Rich broth'},
  'image_url': null,
  'price': {'amount': '51.25', 'currency': 'ILS'},
};
const _other = {
  'id': _spicy,
  'description': _ramen,
  'image_url': null,
  'name': {'ar': 'رامن حار', 'en': 'Spicy Ramen'},
  'price': {'amount': '35.00', 'currency': 'ILS'},
};
const _menu = {
  'id': _restaurant,
  'slug': 'samboro-ramen',
  'name': {'ar': 'سامبورو', 'en': 'Samboro'},
  'description': _ramen,
  'cover_url': null,
  'sections': [
    {
      'id': '39223f68-89d8-43a3-b1c8-133e2f800785',
      'name': _ramen,
      'items': [_dish, _other],
    },
  ],
};
const _product = {
  ..._dish,
  'restaurant_id': _restaurant,
  'revision': '1',
  'availability': {'open': true, 'paused': false, 'in_stock': true},
  'groups': [],
};

Future<void> _open(
  WidgetTester tester, {
  Map<String, Object?> product = _product,
  bool soldOut = false,
  bool paused = false,
  bool open = true,
  bool offlineOnce = false,
  bool rejectFirst = false,
}) async {
  final repository = HttpCatalogRepository(
    client: MockClient((request) async {
      if (offlineOnce && request.url.path.endsWith('/availability')) {
        offlineOnce = false;
        throw http.ClientException('Offline');
      }
      if (request.url.path.endsWith('/calculate')) {
        final payload = jsonDecode(request.body);
        expect(request.method, 'POST');
        expect(payload['selections'], hasLength(2));
        if (rejectFirst) {
          rejectFirst = false;
          return http.Response('', 400);
        }
        final large = request.body.contains(
          'aac3c0d4-5a41-4a36-851b-78cff131ca8c',
        );
        final amount = large
            ? '58.50'
            : payload['quantity'] == 2
            ? '107.00'
            : '53.50';
        return http.Response(
          jsonEncode({'amount': amount, 'currency': 'ILS'}),
          200,
          headers: {'content-type': 'application/json'},
        );
      }
      final body = switch (request.url.path) {
        '/api/v1/restaurants' => {
          'items': [_menu],
        },
        '/api/v1/restaurants/samboro-ramen' => _menu,
        '/api/v1/restaurants/$_restaurant/availability' => {
          'paused': paused,
          'open': open,
          'sold_out': [if (soldOut) _chicken],
        },
        '/api/v1/restaurants/$_restaurant/products/$_chicken' => {
          ...product,
          'availability': {
            'paused': paused,
            'open': open,
            'in_stock': !soldOut,
          },
        },
        '/api/v1/restaurants/$_restaurant/products/$_spicy' => {
          ..._product,
          ..._other,
        },
        _ => throw StateError(request.url.path),
      };
      return http.Response.bytes(
        utf8.encode(jsonEncode(body)),
        200,
        headers: {'content-type': 'application/json'},
      );
    }),
  );
  tester.platformDispatcher.defaultRouteNameTestValue =
      '/restaurants/samboro-ramen';
  addTearDown(tester.platformDispatcher.clearDefaultRouteNameTestValue);
  await tester.pumpWidget(BloomBiteApp(repository: repository, english: true));
  await tester.pumpAndSettle();
}

Future<void> _tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('availability failure keeps dishes browsable and offers retry', (
    tester,
  ) async {
    await _open(tester, offlineOnce: true, soldOut: true, open: false);
    expect(find.text('Chicken Ramen'), findsOneWidget);
    expect(find.text('Availability unknown'), findsOneWidget);
    expect(find.text('Sold out'), findsNothing);
    expect(find.text('Restaurant closed'), findsNothing);
    await _tap(tester, find.text('العربية'));
    expect(find.text('حالة التوفر غير معروفة'), findsOneWidget);
    await _tap(tester, find.text('إعادة المحاولة'));
    expect(find.text('حالة التوفر غير معروفة'), findsNothing);
    expect(find.text('نفد المخزون'), findsOneWidget);
    expect(find.text('المطعم مغلق'), findsOneWidget);
  });

  for (final (soldOut, paused, open) in [
    (true, false, true),
    (true, true, false),
    (false, true, true),
    (false, false, false),
    (false, false, true),
  ]) {
    testWidgets(
      'browsable menu and product soldOut=$soldOut paused=$paused open=$open',
      (tester) async {
        await _open(tester, soldOut: soldOut, paused: paused, open: open);
        void assertStatus() {
          expect(
            find.text('Sold out'),
            soldOut ? findsOneWidget : findsNothing,
          );
          expect(
            find.text('Ordering paused'),
            paused ? findsOneWidget : findsNothing,
          );
          expect(
            find.text('Restaurant closed'),
            open ? findsNothing : findsOneWidget,
          );
        }

        assertStatus();
        await _tap(tester, find.text('Chicken Ramen'));
        assertStatus();
        expect(find.text('51.25 ILS'), findsOneWidget);
      },
    );
  }
  testWidgets(
    'opening dishes uses their own localized details and exact totals',
    (tester) async {
      await _open(tester);
      await _tap(tester, find.text('Chicken Ramen'));
      expect(find.text('Spicy Ramen'), findsNothing);
      expect(find.text('51.25 ILS'), findsOneWidget);
      await _tap(tester, find.bySemanticsLabel('Increase quantity'));
      expect(find.text('102.50 ILS'), findsOneWidget);
      expect(
        tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNotNull,
      );
      await _tap(tester, find.text('العربية'));
      expect(find.text('رامن الدجاج'), findsOneWidget);
      expect(find.text('102.50 ILS'), findsOneWidget);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      await _tap(tester, find.text('رامن حار'));
      expect(find.text('35.00 ILS'), findsOneWidget);
      await _tap(tester, find.text('English'));
      expect(find.text('Spicy Ramen'), findsOneWidget);
      expect(find.text('Chicken Ramen'), findsNothing);
    },
  );

  const groups = [
    {
      'id': '13852670-b512-4954-a33e-901d628fdc71',
      'name': {'en': 'Size', 'ar': 'الحجم'},
      'min': 1,
      'max': 1,
      'choices': [
        {
          'id': '74d8c420-ea7c-46ac-8927-d360343fa2e8',
          'name': {'en': 'Regular', 'ar': 'عادي'},
          'delta': '0.00',
          'available': true,
        },
        {
          'id': 'aac3c0d4-5a41-4a36-851b-78cff131ca8c',
          'name': {'en': 'Large', 'ar': 'كبير'},
          'delta': '5.00',
          'available': true,
        },
      ],
    },
    {
      'id': '36d0adbb-d975-47e4-afa9-a329d178c59f',
      'name': {'en': 'Extras', 'ar': 'الإضافات'},
      'min': 0,
      'max': 1,
      'choices': [
        {
          'id': 'b57b383f-68ab-4a89-87f2-0507ad10160c',
          'name': {'en': 'Egg', 'ar': 'بيض'},
          'delta': '2.25',
          'available': true,
        },
        {
          'id': 'a2779508-6329-4388-8740-c8438708a36b',
          'name': {'en': 'Corn', 'ar': 'ذرة'},
          'delta': '0.75',
          'available': true,
        },
        {
          'id': '3692d250-72d0-488b-9325-919a366be39f',
          'name': {'en': 'Onion', 'ar': 'بصل'},
          'delta': '1.00',
          'available': false,
        },
      ],
    },
  ];
  testWidgets(
    'guest can retry validation, return and combine only matching selections',
    (tester) async {
      await _open(
        tester,
        product: {..._product, 'groups': groups},
        rejectFirst: true,
      );
      await _tap(tester, find.text('Chicken Ramen'));
      await _tap(tester, find.text('Regular'));
      await _tap(tester, find.text('Egg'));
      await _tap(tester, find.text('Add to cart'));
      expect(
        find.text('Could not validate your selection. Try again.'),
        findsOneWidget,
      );
      await _tap(tester, find.text('Add to cart'));
      expect(find.text('Regular · Egg'), findsOneWidget);
      expect(find.text('Sign in to checkout'), findsOneWidget);
      for (final size in ['Regular', 'Large']) {
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
        await _tap(tester, find.text('Chicken Ramen'));
        await _tap(tester, find.text('Egg'));
        await _tap(tester, find.text(size));
        await _tap(tester, find.text('Add to cart'));
      }
      expect(find.text('Regular · Egg'), findsOneWidget);
      expect(find.text('Large · Egg'), findsOneWidget);
      expect(find.text('107.00 ILS'), findsOneWidget);
      expect(find.text('165.50 ILS'), findsOneWidget);
    },
  );
  testWidgets('required size and bounded extras recalculate exact totals', (
    tester,
  ) async {
    await _open(
      tester,
      product: {
        ..._product,
        'groups': groups,
        'price': {'amount': '49.00', 'currency': 'ILS'},
      },
    );
    await _tap(tester, find.text('Chicken Ramen'));
    expect(find.text('Choose 1 more'), findsOneWidget);
    await _tap(tester, find.text('Large'));
    expect(find.text('Choose 1 more'), findsNothing);
    expect(find.text('54.00 ILS'), findsOneWidget);
    await _tap(tester, find.text('Regular'));
    await _tap(tester, find.text('Onion'));
    expect(find.text('49.00 ILS'), findsOneWidget);
    await _tap(tester, find.text('Egg'));
    expect(find.text('Selection limit reached'), findsOneWidget);
    await _tap(tester, find.text('Corn'));
    expect(find.text('51.25 ILS'), findsOneWidget);
    await _tap(tester, find.bySemanticsLabel('Increase quantity'));
    expect(find.text('102.50 ILS'), findsOneWidget);
    await _tap(tester, find.text('العربية'));
    await _tap(tester, find.text('بيض'));
    expect(find.text('98.00 ILS'), findsOneWidget);
    expect(find.text('بلغت الحد الأقصى للاختيارات'), findsNothing);
  });
}

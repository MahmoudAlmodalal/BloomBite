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
  ..._dish,
  'id': _spicy,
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

Future<void> _open(WidgetTester tester) async {
  final repository = HttpCatalogRepository(
    client: MockClient((request) async {
      final body = switch (request.url.path) {
        '/api/v1/restaurants' => {'items': [_menu]},
        '/api/v1/restaurants/samboro-ramen' => _menu,
        '/api/v1/restaurants/$_restaurant/products/$_chicken' => _product,
        '/api/v1/restaurants/$_restaurant/products/$_spicy' => {
          ..._product, ..._other,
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
  testWidgets('opening dishes uses their own localized details and exact totals', (
    tester,
  ) async {
    await _open(tester);
    await _tap(tester, find.text('Chicken Ramen'));
    expect(find.text('Spicy Ramen'), findsNothing);
    expect(find.text('51.25 ILS'), findsOneWidget);
    await _tap(tester, find.bySemanticsLabel('Increase quantity'));
    expect(find.text('102.50 ILS'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.byType(FilledButton)).onPressed, isNull);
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
  });
}

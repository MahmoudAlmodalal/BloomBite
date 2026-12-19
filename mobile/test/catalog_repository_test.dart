import 'dart:convert';

import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const id = '0b5b71bb-9768-4053-aa6f-07490a95c750';
const name = {'ar': 'رامن', 'en': 'Ramen'};
const restaurant = {
  'id': id,
  'slug': 'ramen',
  'name': name,
  'description': name,
  'cover_url': null,
};
const dish = {
  'id': id,
  'name': name,
  'description': name,
  'price': {'amount': '49.00', 'currency': 'ILS'},
  'image_url': null,
};
Map<String, dynamic> menu(Map item) => {
  ...restaurant,
  'sections': [
    {
      'id': id,
      'name': name,
      'items': [item],
    },
  ],
};

void main() {
  final urls = <Uri>[];
  CatalogRepository repository(
    Object? body, {
    int status = 200,
    String mime = 'application/json',
  }) => HttpCatalogRepository(
    origin: 'https://catalog.example/',
    client: MockClient((request) async {
      urls.add(request.url);
      return http.Response.bytes(
        utf8.encode(jsonEncode(body)),
        status,
        headers: {'content-type': mime},
      );
    }),
  );

  test(
    'anonymous restaurant reads preserve Unicode, identity and decimal strings',
    () async {
      final list = await repository({
        'items': [restaurant],
      }).listRestaurants();
      expect(list.single.name.ar, 'رامن');
      final detail = await repository(menu(dish)).getMenu(list.single.slug);
      expect(detail.id, list.single.id);
      expect(detail.sections.single.items.single.price.amount, '49.00');
      expect(urls.map((url) => url.toString()), [
        'https://catalog.example/api/v1/restaurants',
        'https://catalog.example/api/v1/restaurants/ramen',
        'https://catalog.example/api/v1/restaurants/$id/availability',
      ]);
    },
  );

  test(
    'gateway redirects cannot turn into empty or unavailable catalog data',
    () async {
      final repo = HttpCatalogRepository(
        client: MockClient((request) async {
          if (request.followRedirects) {
            return http.Response(
              '{"items":[]}',
              200,
              headers: {'content-type': 'application/json'},
            );
          }
          return http.Response('', 302, headers: {'location': '/gateway'});
        }),
      );
      await expectLater(repo.listRestaurants(), throwsFormatException);
      await expectLater(repo.getMenu('ramen'), throwsFormatException);
    },
  );

  test('invalid menus are retryable, never empty or unavailable', () async {
    for (final body in [
      null,
      restaurant,
      {...menu(dish), 'slug': 'other'},
      {...menu(dish), 'id': 'broken'},
      menu({
        ...dish,
        'name': {'ar': ' ', 'en': 'Ramen'},
      }),
      menu({
        ...dish,
        'price': {'amount': 49.0, 'currency': 'ILS'},
      }),
      menu({
        ...dish,
        'price': {'amount': '49.0', 'currency': 'ILS'},
      }),
      menu({
        ...dish,
        'price': {'amount': '49.00', 'currency': 'usd'},
      }),
      menu({...dish, 'image_url': 'javascript:bad'}),
      menu({...dish}..remove('image_url')),
    ]) {
      await expectLater(
        repository(body).getMenu('ramen'),
        throwsFormatException,
      );
    }
  });

  test('only documented menu error envelopes indicate unavailable', () async {
    final body = {
      'error': {'code': 'restaurant_not_found', 'request_id': id},
    };
    await expectLater(
      repository(body, status: 404).getMenu('ramen'),
      throwsA(isA<CatalogUnavailable>()),
    );
    for (final repo in [
      repository(body, status: 400),
      repository(body, status: 404, mime: 'text/html'),
      repository({
        'error': {'code': 'restaurant_not_found'},
      }, status: 404),
    ]) {
      await expectLater(repo.getMenu('ramen'), throwsFormatException);
    }
    await expectLater(
      repository(body, status: 404).listRestaurants(),
      throwsFormatException,
    );
  });

  test(
    'published dish photos use the configured catalog on menu and detail',
    () async {
      final path = '/api/v1/photos/$id';
      final withPhoto = {...dish, 'image_url': 'https://images.example$path'};
      final restaurant = await repository(menu(withPhoto)).getMenu('ramen');
      final product = await repository({
        ...withPhoto,
        'restaurant_id': id,
        'revision': '42',
        'groups': [],
        'availability': {'open': true, 'paused': false, 'in_stock': true},
      }).getProduct(id, id);
      expect(
        restaurant.sections.single.items.single.imageUrl,
        'https://catalog.example$path',
      );
      expect(product.dish.imageUrl, 'https://catalog.example$path');
    },
  );
}

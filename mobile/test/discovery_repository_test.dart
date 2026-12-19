import 'dart:convert';

import 'package:bloombite/features/discovery/discovery_repository.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _restaurantId = '9e6d728e-2218-4ba3-b2a0-4ea4042c4188';
const _dishId = '39fda1ce-dcee-4010-a2a6-61a7d6ebb672';
const _name = {'ar': 'مطعم', 'en': 'Restaurant'};
const _restaurant = {
  'type': 'restaurant',
  'id': _restaurantId,
  'slug': 'samboro-ramen',
  'name': _name,
  'description': _name,
  'image_url': null,
  'availability': {'open': true, 'paused': false},
};
const _product = {
  'type': 'product',
  'id': _dishId,
  'restaurant': {'id': _restaurantId, 'slug': 'samboro-ramen', 'name': _name},
  'name': _name,
  'description': _name,
  'price': {'amount': '49.00', 'currency': 'ILS'},
  'image_url': 'https://media.example/dish.png',
  'availability': {'open': false, 'paused': true, 'in_stock': false},
};

http.Response _json(Object? body, {int status = 200, String? type}) =>
    http.Response.bytes(
      utf8.encode(jsonEncode(body)),
      status,
      headers: {'content-type': type ?? 'application/json; charset=utf-8'},
    );

HttpDiscoveryRepository _repo(Object? body, {int status = 200, String? type}) =>
    HttpDiscoveryRepository(
      origin: 'https://catalog.example/',
      client: MockClient((_) async => _json(body, status: status, type: type)),
    );

void main() {
  test('search forwards the normalized query, point and limit', () async {
    final requests = <http.Request>[];
    final repository = HttpDiscoveryRepository(
      origin: 'https://catalog.example/',
      client: MockClient((request) async {
        requests.add(request);
        return _json({
          'items': [_restaurant, _product],
        });
      }),
    );

    final items = await repository.search(
      query: '  رامن   دجاج ',
      latitude: ' 31.500000 ',
      longitude: ' 34.500000 ',
      limit: 7,
    );

    final request = requests.single;
    expect(request.method, 'GET');
    expect(request.url.toString(), startsWith('https://catalog.example/'));
    expect(request.url.path, '/api/v1/discovery/search');
    expect(request.url.queryParameters, {
      'q': 'رامن دجاج',
      'latitude': '31.500000',
      'longitude': '34.500000',
      'limit': '7',
    });
    expect(request.followRedirects, isFalse);

    final restaurant = items[0] as DiscoveryRestaurant;
    expect(restaurant.id, _restaurantId);
    expect(restaurant.slug, 'samboro-ramen');
    expect(restaurant.name.ar, 'مطعم');
    expect(restaurant.description.en, 'Restaurant');
    expect(restaurant.imageUrl, isNull);
    expect(restaurant.open, isTrue);
    expect(restaurant.paused, isFalse);

    final product = items[1] as DiscoveryProduct;
    expect(product.id, _dishId);
    expect(product.restaurantId, _restaurantId);
    expect(product.restaurantSlug, 'samboro-ramen');
    expect(product.restaurantName.en, 'Restaurant');
    expect(product.price.amount, '49.00');
    expect(product.price.currency, 'ILS');
    expect(product.imageUrl, 'https://media.example/dish.png');
    expect(product.open, isFalse);
    expect(product.paused, isTrue);
    expect(product.inStock, isFalse);
  });

  test('search omits a location when no point is supplied', () async {
    final requests = <http.Request>[];
    final repository = HttpDiscoveryRepository(
      origin: 'http://127.0.0.1:8000',
      client: MockClient((request) async {
        requests.add(request);
        return _json({'items': []});
      }),
    );

    expect(await repository.search(query: ' Pizza '), isEmpty);
    expect(requests.single.url.queryParameters, {'q': 'Pizza', 'limit': '20'});
  });

  test('invalid input fails before any network call', () async {
    var calls = 0;
    final repository = HttpDiscoveryRepository(
      origin: 'https://catalog.example/',
      client: MockClient((_) async {
        calls++;
        return _json({'items': []});
      }),
    );

    Future<void> rejects({
      required String query,
      String? latitude,
      String? longitude,
      int limit = 20,
    }) async {
      await expectLater(
        repository.search(
          query: query,
          latitude: latitude,
          longitude: longitude,
          limit: limit,
        ),
        throwsFormatException,
      );
    }

    await rejects(query: '');
    await rejects(query: '   ');
    await rejects(query: 'x' * 81);
    await rejects(query: 'pizza', latitude: '31.5');
    await rejects(query: 'pizza', longitude: '34.5');
    await rejects(query: 'pizza', latitude: '91', longitude: '34.5');
    await rejects(query: 'pizza', latitude: '31.5', longitude: '181');
    await rejects(query: 'pizza', latitude: 'abc', longitude: '34.5');
    await rejects(
      query: 'pizza',
      latitude: '31.5',
      longitude: '34.5',
      limit: 0,
    );
    await rejects(
      query: 'pizza',
      latitude: '31.5',
      longitude: '34.5',
      limit: 51,
    );
    expect(calls, 0);

    for (final origin in [
      'ftp://catalog.example',
      'https://user:pass@catalog.example',
      'https://catalog.example/path',
      'https://catalog.example/?x=1',
    ]) {
      await expectLater(
        HttpDiscoveryRepository(
          origin: origin,
          client: MockClient((_) async => _json({'items': []})),
        ).search(query: 'pizza'),
        throwsFormatException,
      );
    }
  });

  test('malformed or ambiguous discovery results are failures', () async {
    final cases = <Object?>[
      null,
      {},
      {'items': null},
      {
        'items': [
          {..._restaurant, 'id': 'broken'},
        ],
      },
      {
        'items': [
          {..._restaurant, 'slug': 'Bad Slug'},
        ],
      },
      {
        'items': [
          {
            ..._restaurant,
            'name': {'ar': ' ', 'en': 'Restaurant'},
          },
        ],
      },
      {
        'items': [
          {..._restaurant, 'image_url': 'http://media.example/dish.png'},
        ],
      },
      {
        'items': [
          _restaurant,
          {..._restaurant},
        ],
      },
      {
        'items': [
          _restaurant,
          {..._restaurant, 'id': _restaurantId.toUpperCase()},
        ],
      },
      {
        'items': [
          {..._restaurant, 'slug': 's' * 81},
        ],
      },
      {
        'items': [
          {
            ..._product,
            'restaurant': {
              ...(_product['restaurant'] as Map<String, Object?>),
              'id': 'broken',
            },
          },
        ],
      },
      {
        'items': [
          {
            ..._product,
            'price': {'amount': '49.0', 'currency': 'ILS'},
          },
        ],
      },
      {
        'items': [
          {
            ..._product,
            'price': {'amount': '49.00', 'currency': 'usd'},
          },
        ],
      },
      {
        'items': [
          {
            ..._product,
            'availability': {'open': true, 'paused': false},
          },
        ],
      },
      {
        'items': [
          {..._product}..remove('image_url'),
        ],
      },
      {
        'items': [
          _product,
          {..._product, 'id': _dishId.toUpperCase()},
        ],
      },
      {
        'items': [
          for (var index = 0; index < 51; index++)
            {
              ..._restaurant,
              'id':
                  '00000000-0000-0000-0000-${index.toString().padLeft(12, '0')}',
            },
        ],
      },
    ];

    for (final body in cases) {
      await expectLater(
        _repo(body).search(query: 'pizza'),
        throwsFormatException,
        reason: jsonEncode(body),
      );
    }
  });

  test(
    'documented invalid and unavailable responses are distinguished',
    () async {
      final error = {
        'error': {'code': 'catalog_unavailable', 'request_id': _restaurantId},
      };
      for (final status in [400, 503]) {
        await expectLater(
          _repo(error, status: status).search(query: 'pizza'),
          throwsA(isA<DiscoveryUnavailable>()),
        );
      }

      for (final (body, status, type) in <(Object?, int, String?)>[
        (error, 404, null),
        (
          {
            'error': {'code': 'catalog_unavailable'},
          },
          503,
          null,
        ),
        (
          {
            'error': {'code': 'catalog_unavailable', 'request_id': 'broken'},
          },
          503,
          null,
        ),
        ({'error': 'catalog_unavailable'}, 503, null),
        (
          {
            'items': [_restaurant],
          },
          503,
          null,
        ),
        (
          {
            'items': [_restaurant],
          },
          201,
          null,
        ),
        (
          {
            'items': [_restaurant],
          },
          200,
          'text/html',
        ),
        (
          {
            'items': [_restaurant],
          },
          400,
          'text/html',
        ),
        ('{broken', 200, null),
      ]) {
        await expectLater(
          _repo(body, status: status, type: type).search(query: 'pizza'),
          throwsFormatException,
          reason: '$status $type $body',
        );
      }
    },
  );
}

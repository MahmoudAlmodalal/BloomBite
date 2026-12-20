import 'dart:convert';

import 'package:bloombite/features/promotions/promotion_banners.dart';
import 'package:bloombite/features/promotions/promotions_repository.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

const _restId = '11111111-1111-4111-8111-111111111111';
const _itemId = '22222222-2222-4222-8222-222222222222';

http.Response _json(Object body, [int status = 200]) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  status,
  headers: const {'content-type': 'application/json; charset=utf-8'},
);

Map<String, dynamic> _bannerJson({
  int id = 10,
  String title = 'Weekend Pizza Deal',
  String imageUrl = 'https://cdn.example.com/banner.jpg',
  String restaurantId = _restId,
  String restaurantSlug = 'olive-cafe',
  String? itemId,
}) => {
  'id': id,
  'title': title,
  'image_url': imageUrl,
  'restaurant_id': restaurantId,
  'restaurant_slug': restaurantSlug,
  'item_id': itemId,
};

class _FakeBannerRepo implements PromotionsRepository {
  _FakeBannerRepo({
    this.onBanners,
    this.onBanner,
  });

  final Future<List<PromotionBanner>> Function(String locale)? onBanners;
  final Future<PromotionBanner?> Function(int id, String locale)? onBanner;

  @override
  Future<List<CouponOffer>> coupons({required String locale}) async => const [];

  @override
  Future<List<PromotionBanner>> banners({required String locale}) =>
      onBanners?.call(locale) ?? Future.value(const []);

  @override
  Future<PromotionBanner?> banner(int id, {required String locale}) =>
      onBanner?.call(id, locale) ?? Future.value(null);
}

Widget _wrap(Widget child, {Locale locale = const Locale('en')}) => MaterialApp(
  locale: locale,
  supportedLocales: const [Locale('ar'), Locale('en')],
  localizationsDelegates: GlobalMaterialLocalizations.delegates,
  home: Scaffold(body: SingleChildScrollView(child: child)),
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() async {
    final loader = FontLoader('Almarai')
      ..addFont(rootBundle.load('assets/fonts/Almarai-Regular.ttf'))
      ..addFont(rootBundle.load('assets/fonts/Almarai-Bold.ttf'))
      ..addFont(rootBundle.load('assets/fonts/Almarai-ExtraBold.ttf'));
    await loader.load();
  });

  test('HttpPromotionsRepository fetches localized banners and handles 404 revalidation', () async {
    final seen = <Uri>[];
    var withdrawn = false;
    final client = MockClient((request) async {
      seen.add(request.url);
      if (request.url.path == '/api/v1/promotions/banners') {
        final locale = request.url.queryParameters['locale'];
        return _json({
          'banners': [
            _bannerJson(
              title: locale == 'ar' ? 'عرض البيتزا' : 'Pizza Deal',
              itemId: _itemId,
            ),
          ],
        });
      }
      if (request.url.path == '/api/v1/promotions/banners/10') {
        if (withdrawn) {
          return _json({
            'error': {'code': 'banner_not_found', 'request_id': _restId},
          }, 404);
        }
        return _json(_bannerJson(title: 'Pizza Deal', itemId: _itemId));
      }
      return _json({}, 500);
    });
    final repo = HttpPromotionsRepository(
      origin: 'http://catalog.test',
      client: client,
    );

    final en = await repo.banners(locale: 'en');
    expect(en, hasLength(1));
    expect(en.single.title, 'Pizza Deal');
    expect(en.single.restaurantSlug, 'olive-cafe');
    expect(en.single.itemId, _itemId);

    final ar = await repo.banners(locale: 'ar');
    expect(ar.single.title, 'عرض البيتزا');

    expect(await repo.banner(10, locale: 'en'), isNotNull);
    withdrawn = true;
    expect(await repo.banner(10, locale: 'en'), isNull);
    expect(seen.map((u) => u.queryParameters['locale']).toList(), ['en', 'ar', 'en', 'en']);
  });

  test('HttpPromotionsRepository rejects non-HTTPS banner image and invalid slug', () async {
    final client = MockClient((request) async => _json({
      'banners': [
        _bannerJson(imageUrl: 'http://insecure.example.com/a.jpg'),
      ],
    }));
    final repo = HttpPromotionsRepository(origin: 'http://catalog.test', client: client);
    expect(() => repo.banners(locale: 'en'), throwsFormatException);

    final badSlugClient = MockClient((request) async => _json({
      'banners': [
        _bannerJson(restaurantSlug: '../admin'),
      ],
    }));
    final badSlugRepo = HttpPromotionsRepository(origin: 'http://catalog.test', client: badSlugClient);
    expect(() => badSlugRepo.banners(locale: 'en'), throwsFormatException);
  });

  testWidgets('PromotionBanners switches locale, navigates after revalidation, and blocks stale links', (tester) async {
    String? openedRestaurant;
    (String, String)? openedProduct;
    var stale = false;
    final repo = _FakeBannerRepo(
      onBanners: (locale) async => [
        PromotionBanner(
          id: 1,
          title: locale == 'ar' ? 'عرض المطعم' : 'Restaurant Deal',
          imageUrl: 'https://cdn.example.com/rest.jpg',
          restaurantId: _restId,
          restaurantSlug: 'olive-cafe',
          itemId: null,
        ),
        PromotionBanner(
          id: 2,
          title: locale == 'ar' ? 'عرض الصنف' : 'Dish Deal',
          imageUrl: 'https://cdn.example.com/dish.jpg',
          restaurantId: _restId,
          restaurantSlug: 'olive-cafe',
          itemId: _itemId,
        ),
      ],
      onBanner: (id, locale) async {
        if (stale && id == 1) return null;
        return PromotionBanner(
          id: id,
          title: id == 1 ? 'Restaurant Deal' : 'Dish Deal',
          imageUrl: 'https://cdn.example.com/a.jpg',
          restaurantId: _restId,
          restaurantSlug: 'olive-cafe',
          itemId: id == 2 ? _itemId : null,
        );
      },
    );

    await tester.pumpWidget(_wrap(
      PromotionBanners(
        repository: repo,
        onOpenRestaurant: (slug) => openedRestaurant = slug,
        onOpenProduct: (restId, itemId) => openedProduct = (restId, itemId),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Restaurant Deal'), findsOneWidget);
    expect(find.text('Dish Deal'), findsOneWidget);

    await tester.tap(find.text('Dish Deal'));
    await tester.pumpAndSettle();
    expect(openedProduct, (_restId, _itemId));

    // Withdraw banner 1 before tapping -> no navigation, banner removed, safe notice shown.
    stale = true;
    await tester.tap(find.text('Restaurant Deal'));
    await tester.pumpAndSettle();
    expect(openedRestaurant, isNull);
    expect(find.text('Restaurant Deal'), findsNothing);
    expect(find.text('This promotion is no longer available.'), findsOneWidget);

    // Switch locale to Arabic -> reloads Arabic banner copy.
    await tester.pumpWidget(_wrap(
      PromotionBanners(
        repository: repo,
        onOpenRestaurant: (slug) => openedRestaurant = slug,
        onOpenProduct: (restId, itemId) => openedProduct = (restId, itemId),
      ),
      locale: const Locale('ar'),
    ));
    await tester.pumpAndSettle();
    expect(find.text('عرض الصنف'), findsOneWidget);
  });

  testWidgets('PromotionBanners renders nothing when empty or failing', (tester) async {
    final repo = _FakeBannerRepo(onBanners: (_) async => const []);
    await tester.pumpWidget(_wrap(PromotionBanners(repository: repo)));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('promotion-banners')), findsNothing);
  });
}

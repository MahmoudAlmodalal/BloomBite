import 'dart:convert';

import 'package:bloombite/features/commerce/coupons_screen.dart';
import 'package:bloombite/features/promotions/promotions_repository.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';

http.Response _json(Object body, [int status = 200]) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  status,
  headers: const {'content-type': 'application/json; charset=utf-8'},
);

Map<String, dynamic> _couponJson({
  String code = 'SAVE15',
  String title = 'Weekend Saver',
  String terms = 'Dine-in excluded.',
  String benefit = '15% off (up to 25.00 ILS)',
  String targets = 'Olive Cafe',
  String minimumSpend = '50.00',
  String currency = 'ILS',
  String usage = '1 per account',
  String expiresAt = '2026-12-31T23:59:59+00:00',
}) => {
  'code': code,
  'title': title,
  'terms': terms,
  'benefit': benefit,
  'targets': targets,
  'minimum_spend': minimumSpend,
  'currency': currency,
  'usage': usage,
  'expires_at': expiresAt,
};

class _FakeCouponRepo implements PromotionsRepository {
  _FakeCouponRepo(this.onCoupons);

  final Future<List<CouponOffer>> Function(String locale) onCoupons;

  @override
  Future<List<CouponOffer>> coupons({required String locale}) => onCoupons(locale);

  @override
  Future<List<PromotionBanner>> banners({required String locale}) async => const [];

  @override
  Future<PromotionBanner?> banner(int id, {required String locale}) async => null;
}

Widget _wrap(Widget child, {Locale locale = const Locale('en')}) => MaterialApp(
  locale: locale,
  supportedLocales: const [Locale('ar'), Locale('en')],
  localizationsDelegates: GlobalMaterialLocalizations.delegates,
  home: child,
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  String? copiedText;

  setUpAll(() async {
    final loader = FontLoader('Almarai')
      ..addFont(rootBundle.load('assets/fonts/Almarai-Regular.ttf'))
      ..addFont(rootBundle.load('assets/fonts/Almarai-Bold.ttf'))
      ..addFont(rootBundle.load('assets/fonts/Almarai-ExtraBold.ttf'));
    await loader.load();
  });

  setUp(() {
    copiedText = null;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(SystemChannels.platform, (call) async {
          if (call.method == 'Clipboard.setData') {
            copiedText = (call.arguments as Map)['text'] as String?;
          }
          return null;
        });
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(SystemChannels.platform, null);
  });

  test('HttpPromotionsRepository decodes localized coupons', () async {
    final locales = <String?>[];
    final client = MockClient((request) async {
      locales.add(request.url.queryParameters['locale']);
      return _json({'coupons': [_couponJson()]});
    });
    final repo = HttpPromotionsRepository(origin: 'http://catalog.test', client: client);
    final coupons = await repo.coupons(locale: 'ar');
    expect(locales, ['ar']);
    expect(coupons.single.code, 'SAVE15');
    expect(coupons.single.benefit, '15% off (up to 25.00 ILS)');
    expect(coupons.single.minimumSpend, '50.00');
    expect(coupons.single.usage, '1 per account');
    expect(coupons.single.expiresAt.toUtc().year, 2026);
  });

  testWidgets('Live CouponsScreen displays offer details and copies exact code', (tester) async {
    final offer = CouponOffer(
      code: 'SAVE15',
      title: 'Weekend Saver',
      terms: 'Delivery only.',
      benefit: '15% off (up to 25.00 ILS)',
      targets: 'Olive Cafe',
      minimumSpend: '50.00',
      currency: 'ILS',
      usage: '1 per account',
      expiresAt: DateTime.utc(2026, 12, 31, 23, 59),
    );
    final repo = _FakeCouponRepo((_) async => [offer]);
    await tester.pumpWidget(_wrap(CouponsScreen(preview: false, repository: repo)));
    await tester.pumpAndSettle();

    expect(find.text('Weekend Saver'), findsOneWidget);
    expect(find.text('15% off (up to 25.00 ILS)'), findsOneWidget);
    expect(find.textContaining('Olive Cafe'), findsOneWidget);
    expect(find.textContaining('50.00 ILS'), findsOneWidget);
    expect(find.textContaining('1 per account'), findsOneWidget);
    expect(find.text('Delivery only.'), findsOneWidget);
    expect(find.text('SAVE15'), findsOneWidget);

    await tester.tap(find.bySemanticsLabel('Copy SAVE15'));
    await tester.pumpAndSettle();
    expect(copiedText, 'SAVE15');
    expect(find.text('SAVE15 copied'), findsOneWidget);
  });

  testWidgets('Live CouponsScreen shows localized empty state when no offers exist', (tester) async {
    final repo = _FakeCouponRepo((_) async => const []);
    await tester.pumpWidget(
      _wrap(CouponsScreen(preview: false, repository: repo), locale: const Locale('ar')),
    );
    await tester.pumpAndSettle();
    expect(find.text('لا توجد عروض متاحة حاليًا.'), findsOneWidget);
  });

  testWidgets('Live CouponsScreen removes offer withdrawn during browsing before copying', (tester) async {
    var withdrawn = false;
    final offer = CouponOffer(
      code: 'SAVE15',
      title: 'Weekend Saver',
      terms: 'Delivery only.',
      benefit: '15% off',
      targets: 'Olive Cafe',
      minimumSpend: '50.00',
      currency: 'ILS',
      usage: '1 per account',
      expiresAt: DateTime.utc(2026, 12, 31, 23, 59),
    );
    final repo = _FakeCouponRepo((_) async => withdrawn ? const [] : [offer]);
    await tester.pumpWidget(_wrap(CouponsScreen(preview: false, repository: repo)));
    await tester.pumpAndSettle();
    expect(find.text('SAVE15'), findsOneWidget);

    withdrawn = true;
    await tester.tap(find.bySemanticsLabel('Copy SAVE15'));
    await tester.pumpAndSettle();
    expect(copiedText, isNull);
    expect(find.text('SAVE15'), findsNothing);
    expect(find.text('This offer is no longer available.'), findsOneWidget);
    expect(find.text('No offers available right now.'), findsOneWidget);
  });
}

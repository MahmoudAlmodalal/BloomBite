import 'dart:io';

import 'package:bloombite/features/catalog/catalog_menu.dart';
import 'package:bloombite/features/catalog/catalog_product.dart';
import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/io_client.dart';
import 'package:material_ui/material_ui.dart';

// Flutter widget tests normally block network access. Limit the real client to
// this opt-in check against the disposable partner browser test server.
class _LiveHttp extends HttpOverrides {}

void main() {
  final phase = Platform.environment['BB_LIVE_PHASE'];
  if (phase == null) return;
  final origin =
      Platform.environment['BB_LIVE_ORIGIN'] ?? 'http://127.0.0.1:3211';
  const phases = {
    'before',
    'updated',
    'arranged',
    'archived',
    'restored',
    'choices',
    'photo',
  };
  if (!phases.contains(phase)) throw ArgumentError('Expected one of $phases');

  testWidgets('published partner menu in Flutter ($phase)', (tester) async {
    await tester.binding.setSurfaceSize(const Size(750, 2800));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final client = (await tester.runAsync(
      () async => IOClient(_LiveHttp().createHttpClient(null)),
    ))!;
    addTearDown(client.close);
    final repository = HttpCatalogRepository(origin: origin, client: client);
    Future<Menu> load(String slug) async =>
        (await tester.runAsync(() => repository.getMenu(slug)))!;
    Future<void> show(Menu menu, TextDirection direction) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Directionality(
            textDirection: direction,
            child: Scaffold(body: CatalogMenu(menu: menu)),
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    final menu = await load('samboro-ramen');
    final dishes = menu.sections.expand((section) => section.items);
    if (phase == 'photo') {
      final gyoza = dishes.singleWhere(
        (item) => item.name.en == 'Chicken Gyoza',
      );
      final photo = Uri.parse(gyoza.imageUrl!);
      expect(photo.origin, Uri.parse(origin).origin);
      expect(photo.path, startsWith('/api/v1/photos/'));
      // Let Flutter's own network image provider fetch and decode the URL
      // in real async time, then check the rendered pixels on the dish card.
      await tester.pumpWidget(const SizedBox());
      await tester.runAsync(
        () => HttpOverrides.runWithHttpOverrides(
          () => precacheImage(
            NetworkImage(photo.toString()),
            tester.element(find.byType(SizedBox)),
          ),
          _LiveHttp(),
        ),
      );
      await show(menu, TextDirection.ltr);
      expect(
        find.descendant(
          of: find.byKey(ValueKey(gyoza.id)),
          matching: find.byWidgetPredicate(
            (widget) => widget is CatalogImage && widget.url == gyoza.imageUrl,
          ),
        ),
        findsOneWidget,
      );
      final rendered = find.descendant(
        of: find.byKey(ValueKey(gyoza.id)),
        matching: find.byType(RawImage),
      );
      expect(tester.widget<RawImage>(rendered).image!.width, greaterThan(0));
      return;
    }
    if (phase == 'choices') {
      final wings = dishes.singleWhere(
        (item) => item.name.en == 'Crispy Chicken Wings',
      );
      final product = (await tester.runAsync(
        () => repository.getProduct(menu.id, wings.id),
      ))!;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: CatalogProduct(product: product)),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('49.00 ILS'), findsOneWidget);
      await tester.tap(find.text('Sauce'));
      await tester.pumpAndSettle();
      expect(find.text('51.25 ILS'), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('Increase quantity'));
      await tester.pumpAndSettle();
      expect(find.text('102.50 ILS'), findsOneWidget);
      return;
    }
    const chickenId = 'c6ca95d5-0332-4da3-9a9b-5347c602bff8';
    final expectedPrice = phase == 'before' ? '49.00' : '51.25';
    final arranged = {'arranged', 'archived', 'restored'}.contains(phase);
    final spicyHidden = phase == 'archived' || phase == 'restored';
    await tester.runAsync(() async {
      final read = repository.getProduct(menu.id, chickenId);
      if (phase == 'archived') {
        await expectLater(read, throwsA(isA<CatalogUnavailable>()));
      } else {
        expect((await read).dish.price.amount, expectedPrice);
      }
    });
    for (final en in [true, false]) {
      await show(menu, en ? TextDirection.ltr : TextDirection.rtl);
      final chicken = en
          ? (phase == 'before' ? 'Chicken Ramen' : 'New Chicken Ramen')
          : 'رامن الدجاج';
      final visible = phase != 'archived';
      expect(find.text(chicken), visible ? findsOneWidget : findsNothing);
      expect(
        find.text('$expectedPrice ILS'),
        visible ? findsOneWidget : findsNothing,
      );
      expect(
        find.text(en ? 'Spicy Miso Ramen' : 'رامن ميسو الحار'),
        spicyHidden ? findsNothing : findsOneWidget,
      );
      final names = en
          ? ['Mint tea', 'Lemonade', 'Pudding']
          : ['شاي', 'ليمون', 'مهلبية'];
      final shown = find.byWidgetPredicate(
        (w) => w is Text && names.contains(w.data),
      );
      expect(
        tester.widgetList<Text>(shown).map((w) => w.data),
        arranged ? names : isEmpty,
      );
    }
    if (Platform.environment['BB_LIVE_OLIVE'] == '1') {
      await show(await load('olive-cafe'), TextDirection.ltr);
      expect(find.text('Mint Tea'), findsOneWidget);
      expect(find.text('2.50 ILS'), findsOneWidget);
    }
  });
}

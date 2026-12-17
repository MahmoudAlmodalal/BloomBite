import 'package:bloombite/features/catalog/catalog_menu.dart';
import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

const _soup = LocalizedText(ar: 'شوربة', en: 'Soup');
const _description = LocalizedText(
  ar: 'مرق الخضار مع الأعشاب الطازجة والليمون',
  en: 'Vegetable broth with fresh herbs and lemon',
);
const _menu = Menu(
  id: '8239be10-105d-4ce7-ba74-317de745e0a1',
  slug: 'olive',
  name: LocalizedText(ar: 'زيتونة', en: 'Olive'),
  description: LocalizedText(ar: 'طعام بيتي', en: 'Home cooking'),
  coverUrl: null,
  sections: [
    Section(
      id: '8239be10-105d-4ce7-ba74-317de745e0a2',
      name: _soup,
      items: [
        Dish(
          id: '8239be10-105d-4ce7-ba74-317de745e0a3',
          name: _soup,
          description: _description,
          imageUrl: null,
          price: Price(amount: '51.25', currency: 'ILS'),
        ),
      ],
    ),
    Section(
      id: '8239be10-105d-4ce7-ba74-317de745e0a4',
      name: _soup,
      items: [
        Dish(
          id: '8239be10-105d-4ce7-ba74-317de745e0a5',
          name: _soup,
          description: _description,
          imageUrl: 'https://example.invalid/broken.png',
          price: Price(amount: '4.00', currency: 'USD'),
        ),
      ],
    ),
    Section(
      id: '8239be10-105d-4ce7-ba74-317de745e0a6',
      name: LocalizedText(ar: 'مشروبات', en: 'Drinks'),
      items: [],
    ),
  ],
);

Widget _screen({bool english = true, bool dark = false, Menu menu = _menu}) =>
    MaterialApp(
      theme: ThemeData(brightness: dark ? Brightness.dark : Brightness.light),
      home: Directionality(
        textDirection: english ? TextDirection.ltr : TextDirection.rtl,
        child: Scaffold(body: CatalogMenu(menu: menu)),
      ),
    );

void main() {
  testWidgets('identical names filter independently across languages', (
    tester,
  ) async {
    await tester.pumpWidget(_screen());
    await tester.pumpAndSettle();
    final first = find.text('51.25 ILS');
    final second = find.text('4.00 USD');
    expect(tester.getTopLeft(first).dy, lessThan(tester.getTopLeft(second).dy));
    await tester.tap(find.text('Soup').at(1));
    await tester.pumpAndSettle();
    expect(first, findsNothing);
    expect(second, findsOneWidget);
    await tester.pumpWidget(_screen(english: false));
    await tester.pumpAndSettle();
    expect(first, findsNothing);
    expect(second, findsOneWidget);
    expect(find.text(_description.ar), findsOneWidget);
    await tester.tap(find.text('الكل'));
    await tester.pumpAndSettle();
    expect(first, findsOneWidget);
    expect(second, findsOneWidget);
  });

  for (final english in [true, false]) {
    for (final dark in [true, false]) {
      final variant = '${english ? 'en' : 'ar'} ${dark ? 'dark' : 'light'}';
      testWidgets('empty menu, empty section and All • $variant', (
        tester,
      ) async {
        await tester.binding.setSurfaceSize(const Size(800, 1300));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(_screen(english: english, dark: dark));
        await tester.pumpAndSettle();
        final drinks = find.text(english ? 'Drinks' : 'مشروبات').first;
        await tester.tap(drinks);
        await tester.pumpAndSettle();
        expect(
          find.text(
            english
                ? 'No dishes in this section.'
                : 'لا توجد أطباق في هذا القسم.',
          ),
          findsOneWidget,
        );
        expect(find.text('51.25 ILS'), findsNothing);
        await tester.tap(find.text(english ? 'All' : 'الكل'));
        await tester.pumpAndSettle();
        expect(find.text('51.25 ILS'), findsOneWidget);
        expect(find.text('4.00 USD'), findsOneWidget);
        final fallback = find.bySemanticsLabel(
          english ? 'Image unavailable' : 'الصورة غير متوفرة',
        );
        expect(fallback, findsNWidgets(3));
        await tester.pumpWidget(
          _screen(
            english: english,
            dark: dark,
            menu: Menu(
              id: _menu.id,
              slug: _menu.slug,
              name: _menu.name,
              description: _menu.description,
              coverUrl: 'https://example.invalid/cover.png',
              sections: const [],
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(
          find.text(
            english ? 'No menu sections yet.' : 'لا توجد أقسام في القائمة بعد.',
          ),
          findsOneWidget,
        );
        expect(fallback, findsOneWidget);
      });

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
        testWidgets('live menu • $variant • ${size.width}', (tester) async {
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = size;
          addTearDown(tester.view.resetDevicePixelRatio);
          addTearDown(tester.view.resetPhysicalSize);
          await tester.pumpWidget(_screen(english: english, dark: dark));
          await tester.pumpAndSettle();
          final all = find.text(english ? 'All' : 'الكل');
          final soup = find.text(english ? 'Soup' : 'شوربة').first;
          final offset = tester.getCenter(soup).dx - tester.getCenter(all).dx;
          expect(offset, english ? greaterThan(0) : lessThan(0));
          await tester.scrollUntilVisible(find.text('4.00 USD'), 150);
          await tester.pumpAndSettle();
          expect(
            find.text(english ? _description.en : _description.ar),
            findsWidgets,
          );
          expect(tester.takeException(), isNull);
        });
      }
    }
  }
}

import 'package:flutter/services.dart';
import 'package:bloombite/features/catalog/catalog_repository.dart';
import 'package:bloombite/features/commerce/cart_screen.dart';
import 'package:bloombite/features/commerce/product_screen.dart';
import 'package:bloombite/main.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

const title = LocalizedText(ar: 'المطعم الأول', en: 'First Kitchen');
const other = LocalizedText(ar: 'المطعم الثاني', en: 'Second Kitchen');
const description = LocalizedText(
  ar: 'وصف المطعم',
  en: 'Restaurant description',
);
const dish = LocalizedText(ar: 'رامن الدجاج', en: 'Chicken Ramen');
const section = LocalizedText(ar: 'الأطباق الرئيسية', en: 'Mains');
const first = Restaurant(
  id: 'first',
  slug: 'first-kitchen',
  name: title,
  description: description,
  coverUrl: null,
);
const second = Restaurant(
  id: 'second',
  slug: 'second-kitchen',
  name: other,
  description: description,
  coverUrl: null,
);

class _Repository implements CatalogRepository {
  @override
  Future<Price> calculate(
    String restaurantId,
    String itemId,
    int quantity,
    List<Map<String, String>> selections,
  ) async => throw UnimplementedError();
  List<Restaurant> published = [first];
  final reads = <String>[];
  String amount = '49.00';

  @override
  Future<List<Restaurant>> listRestaurants() async => published;

  @override
  Future<Product> getProduct(String restaurantId, String itemId) async =>
      Product(
        dish: Dish(
          id: itemId,
          name: dish,
          description: description,
          price: Price(amount: amount, currency: 'ILS'),
          imageUrl: null,
        ),
        revision: '1',
        open: true,
        paused: false,
        inStock: true,
      );

  @override
  Future<Menu> getMenu(String slug) async {
    reads.add(slug);
    final entry = published.singleWhere((r) => r.slug == slug);
    return Menu(
      id: entry.id,
      slug: slug,
      name: entry.name,
      description: description,
      coverUrl: null,
      sections: [
        Section(
          id: 'mains',
          name: section,
          items: [
            Dish(
              id: 'ramen',
              name: dish,
              description: description,
              price: Price(amount: amount, currency: 'ILS'),
              imageUrl: null,
            ),
          ],
        ),
      ],
    );
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() async {
    final font = FontLoader('Almarai');
    for (final weight in ['Regular', 'Bold', 'ExtraBold']) {
      font.addFont(rootBundle.load('assets/fonts/Almarai-$weight.ttf'));
    }
    await font.load();
  });
  for (final english in [false, true]) {
    for (final dark in [false, true]) {
      testWidgets(
        'open, filter, refresh and change restaurants $english/$dark',
        (tester) async {
          await tester.binding.setSurfaceSize(const Size(390, 844));
          addTearDown(() => tester.binding.setSurfaceSize(null));
          final repository = _Repository();
          await tester.pumpWidget(
            BloomBiteApp(english: english, dark: dark, repository: repository),
          );
          await tester.pumpAndSettle();
          Future<void> tap(String label) async {
            final target = find.text(label).first;
            await tester.ensureVisible(target);
            await tester.pumpAndSettle();
            await tester.tap(target);
            await tester.pumpAndSettle();
          }

          Future<void> back() async {
            await tester.binding.handlePopRoute();
            await tester.pumpAndSettle();
          }

          expect(find.text(english ? other.en : other.ar), findsNothing);
          await tap(english ? title.en : title.ar);
          await tap(english ? section.en : section.ar);
          await tap(english ? 'العربية' : 'English');
          expect(find.text(english ? dish.ar : dish.en), findsOneWidget);
          await tap(english ? 'English' : 'العربية');
          await tap(english ? 'All' : 'الكل');
          await tap(english ? dish.en : dish.ar);
          expect(find.byType(ProductScreen), findsNothing);
          expect(find.byType(CartScreen), findsNothing);
          expect(find.text('49.00 ILS'), findsOneWidget);
          expect(find.text(english ? 'Quantity' : 'الكمية'), findsOneWidget);
          await back();
          expect(repository.reads, [first.slug]);
          repository.published = [second, first];
          repository.amount = '51.25';
          await back();
          final names = find.byWidgetPredicate(
            (w) =>
                w is Text &&
                [title.en, title.ar, other.en, other.ar].contains(w.data),
          );
          expect(
            tester.widget<Text>(names.first).data,
            english ? other.en : other.ar,
          );
          await tap(english ? other.en : other.ar);
          expect(find.text(english ? other.en : other.ar), findsOneWidget);
          await back();
          await tap(english ? title.en : title.ar);
          expect(find.textContaining('51.25 ILS'), findsOneWidget);
          expect(repository.reads, [first.slug, second.slug, first.slug]);
          repository.published = [];
          await back();
          await tester.drag(find.byType(ListView).first, const Offset(0, 900));
          await tester.pumpAndSettle();
          expect(
            find.text(
              english ? 'No restaurants available.' : 'لا توجد مطاعم متاحة.',
            ),
            findsOneWidget,
          );
        },
      );
    }
  }

  testWidgets('saved route reads the requested menu directly', (tester) async {
    final repository = _Repository()..published = [first, second];
    tester.platformDispatcher.defaultRouteNameTestValue =
        '/restaurants/second-kitchen';
    addTearDown(tester.platformDispatcher.clearDefaultRouteNameTestValue);
    await tester.pumpWidget(BloomBiteApp(repository: repository));
    await tester.pumpAndSettle();
    expect(repository.reads, [second.slug]);
    expect(find.text(other.ar), findsOneWidget);
  });
}

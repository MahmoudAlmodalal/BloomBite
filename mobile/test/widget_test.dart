import 'package:bloombite/features/commerce/product_screen.dart';
import 'package:bloombite/features/commerce/restaurant_screen.dart';
import 'package:bloombite/features/discovery/pizza_filters.dart';
import 'package:bloombite/features/discovery/pizza_screen.dart';
import 'package:bloombite/design/bloom_design.dart';
import "package:bloombite/features/discovery/categories_screen.dart";
import "package:bloombite/features/discovery/no_results_screen.dart";
import "package:bloombite/features/discovery/search_screen.dart";
import 'package:bloombite/features/home/home_screen.dart';
import 'package:bloombite/main.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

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
      testWidgets('Home locale $english and dark mode $dark', (tester) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(english: english, dark: dark, preview: true),
        );
        await tester.pumpAndSettle();
        final home = tester.element(find.byType(HomeScreen));
        expect(
          Directionality.of(home),
          english ? TextDirection.ltr : TextDirection.rtl,
        );
        expect(BloomColors.of(home).dark, dark);
        expect(
          find.text(english ? "Today's Deals" : 'عروض اليوم'),
          findsOneWidget,
        );
        expect(find.text(english ? 'Categories' : 'الأصناف'), findsOneWidget);
        expect(
          find.text(english ? 'Most ordered' : 'الأكثر طلبًا'),
          findsOneWidget,
        );
        final bar = find.text(english ? 'Cart' : 'السلة');
        final barPosition = tester.getCenter(bar);
        final scroll = find.byType(ListView).first;
        await tester.scrollUntilVisible(
          find.text(english ? 'All restaurants' : 'كل المطاعم'),
          300,
          scrollable: find
              .descendant(of: scroll, matching: find.byType(Scrollable))
              .first,
        );
        expect(
          find.text(english ? 'All restaurants' : 'كل المطاعم'),
          findsOneWidget,
        );
        expect(tester.getCenter(bar), barPosition);
        expect(tester.takeException(), isNull);
      });
      testWidgets('Search and categories flow $english / $dark', (
        tester,
      ) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(english: english, dark: dark, preview: true),
        );
        await tester.pumpAndSettle();
        await tester.tap(
          find.text(
            english
                ? 'Search for a restaurant or dish...'
                : 'ابحث عن مطعم أو وجبة...',
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byType(SearchScreen), findsOneWidget);
        final field = find.byKey(const ValueKey('search-query'));
        final word = english ? 'Margherita Pizza' : 'كنافة';
        await tester.tap(find.text(word));
        await tester.pumpAndSettle();
        expect(tester.widget<TextField>(field).controller?.text, word);
        await tester.enterText(field, '  ');
        await tester.testTextInput.receiveAction(TextInputAction.search);
        await tester.pumpAndSettle();
        expect(find.byType(NoResultsScreen), findsNothing);
        await tester.enterText(field, 'local demo input');
        await tester.testTextInput.receiveAction(TextInputAction.search);
        await tester.pumpAndSettle();
        expect(find.byType(NoResultsScreen), findsOneWidget);
        expect(
          find.textContaining(english ? 'vegan sushi' : 'سوشي نباتي'),
          findsOneWidget,
        );
        await tester.tap(
          find.text(english ? 'Browse all categories' : 'تصفّح كل الأصناف'),
        );
        await tester.pumpAndSettle();
        expect(find.byType(CategoriesScreen), findsOneWidget);
        expect(
          find.text(english ? 'Burger meals' : 'وجبات البرجر'),
          findsOneWidget,
        );
        final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
        await tester.tap(back);
        await tester.pumpAndSettle();
        expect(find.byType(NoResultsScreen), findsOneWidget);
        await tester.tap(back);
        await tester.pumpAndSettle();
        expect(
          tester.widget<TextField>(field).controller?.text,
          'local demo input',
        );
        await tester.tap(find.text(english ? 'Clear all' : 'مسح الكل'));
        await tester.pumpAndSettle();
        expect(
          find.text(english ? 'Recent searches' : 'عمليات البحث الأخيرة'),
          findsNothing,
        );
        expect(tester.takeException(), isNull);
      });
      testWidgets('Pizza results and local filter $english / $dark', (
        tester,
      ) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(english: english, dark: dark, preview: true),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text(english ? 'Order now' : 'اطلب الآن'));
        await tester.pumpAndSettle();
        expect(find.byType(PizzaScreen), findsOneWidget);
        expect(
          find.text(english ? 'Pepperoni Pizza' : 'بيتزا بيبروني'),
          findsOneWidget,
        );
        await tester.tap(
          find.bySemanticsLabel(
            english ? 'Sort and filter' : 'الفلترة والترتيب',
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byType(PizzaFilters), findsOneWidget);
        await tester.tap(find.text(english ? 'Top rated' : 'الأعلى تقييمًا'));
        await tester.pumpAndSettle();
        await tester.tap(find.text(english ? 'Clear all' : 'مسح الكل'));
        await tester.pumpAndSettle();
        final apply = find.text(english ? 'Show 12 results' : 'عرض 12 نتيجة');
        await tester.ensureVisible(apply);
        await tester.tap(apply);
        await tester.pumpAndSettle();
        expect(find.byType(PizzaFilters), findsNothing);
        expect(find.text(english ? '23 items' : '23 منتج'), findsOneWidget);
        expect(
          find.text(english ? 'Pepperoni Pizza' : 'بيتزا بيبروني'),
          findsOneWidget,
        );
        await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
        await tester.pumpAndSettle();
        expect(find.byType(HomeScreen), findsOneWidget);
        expect(tester.takeException(), isNull);
      });
      testWidgets('Shared restaurant, product, and options $english / $dark', (
        tester,
      ) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(english: english, dark: dark, preview: true),
        );
        await tester.pumpAndSettle();
        final homeScroll = find
            .descendant(
              of: find.byType(HomeScreen),
              matching: find.byType(Scrollable),
            )
            .first;
        final ramen = find.text(english ? 'Ramen House' : 'رامن هاوس');
        await tester.scrollUntilVisible(ramen, 220, scrollable: homeScroll);
        await tester.pumpAndSettle();
        final homePosition = tester.state<ScrollableState>(homeScroll).position;
        homePosition.jumpTo(
          homePosition.pixels + tester.getCenter(ramen).dy - 460,
        );
        await tester.pumpAndSettle();
        await tester.tap(ramen);
        await tester.pumpAndSettle();
        expect(find.byType(RestaurantScreen), findsOneWidget);
        expect(
          find.text(english ? 'Samboro Ramen' : 'سامبورو رامن'),
          findsOneWidget,
        );
        await tester.tap(find.text(english ? 'Chicken Ramen' : 'رامن الدجاج'));
        await tester.pumpAndSettle();
        expect(find.byType(ProductScreen), findsOneWidget);
        expect(
          find.text(english ? 'Margherita Pizza' : 'بيتزا مارغريتا'),
          findsOneWidget,
        );
        await tester.tap(
          find.bySemanticsLabel(english ? 'Increase quantity' : 'زيادة الكمية'),
        );
        await tester.pumpAndSettle();
        expect(find.text(english ? '44.00 ₪' : '₪ 44.00'), findsOneWidget);
        final extras = find
            .bySemanticsLabel(english ? 'Extra cheese' : 'جبنة إضافية')
            .last;
        final productScroll = find
            .descendant(
              of: find.byType(ProductScreen),
              matching: find.byType(Scrollable),
            )
            .first;
        await tester.scrollUntilVisible(extras, 250, scrollable: productScroll);
        await tester.pumpAndSettle();
        final productPosition = tester
            .state<ScrollableState>(productScroll)
            .position;
        productPosition.jumpTo(
          productPosition.pixels + tester.getCenter(extras).dy - 460,
        );
        await tester.pumpAndSettle();
        await tester.tap(extras);
        await tester.pumpAndSettle();
        expect(find.text(english ? '52.00 ₪' : '₪ 52.00'), findsOneWidget);
        await tester.tap(
          find.bySemanticsLabel(english ? 'Decrease quantity' : 'تقليل الكمية'),
        );
        await tester.pumpAndSettle();
        expect(find.text(english ? '26.00 ₪' : '₪ 26.00'), findsOneWidget);
        Navigator.of(tester.element(find.byType(ProductScreen))).pop();
        await tester.pumpAndSettle();
        expect(find.byType(RestaurantScreen), findsOneWidget);
        expect(tester.takeException(), isNull);
      });
    }
  }
}

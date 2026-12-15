import 'package:bloombite/design/bloom_design.dart';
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
    }
  }
}

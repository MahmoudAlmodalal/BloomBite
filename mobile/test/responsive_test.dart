import 'package:bloombite/main.dart';
import 'package:bloombite/features/home/home_screen.dart';
import 'package:bloombite/features/account/account_screen.dart';
import 'package:bloombite/features/commerce/cart_screen.dart';
import 'package:bloombite/features/commerce/checkout_screen.dart';
import 'package:bloombite/features/orders/orders_screen.dart';
import 'package:flutter/widgets.dart';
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
  const sizes = [
    Size(280, 653),
    Size(320, 568),
    Size(390, 844),
    Size(667, 375),
    Size(768, 1024),
    Size(1440, 900),
    Size(2560, 1440),
  ];
  for (final english in [false, true]) {
    for (final dark in [false, true]) {
      for (final size in sizes) {
        testWidgets(
          'Home and bottom-nav $english/$dark ${size.width}x${size.height}',
          (tester) async {
            tester.view.devicePixelRatio = 1;
            tester.view.physicalSize = size;
            addTearDown(tester.view.resetDevicePixelRatio);
            addTearDown(tester.view.resetPhysicalSize);
            await tester.pumpWidget(BloomBiteApp(english: english, dark: dark));
            await tester.pumpAndSettle();
            expect(find.byType(HomeScreen), findsOneWidget);
            expect(tester.takeException(), isNull, reason: 'Home layout');
            final tabs = [
              (english ? 'Cart' : 'السلة', CartScreen),
              (english ? 'Orders' : 'الطلبات', OrdersScreen),
              (english ? 'Account' : 'حسابي', AccountScreen),
            ];
            for (final (label, screen) in tabs) {
              await tester.tap(find.bySemanticsLabel(RegExp('^$label')));
              await tester.pumpAndSettle();
              final destination = find.byType(screen);
              expect(destination, findsOneWidget);
              expect(tester.takeException(), isNull, reason: '$label layout');
              if (!dark && screen == CartScreen) {
                await tester.tap(
                  find.text(english ? 'Continue to payment' : 'متابعة الدفع'),
                );
                await tester.pumpAndSettle();
                final checkout = find.byType(CheckoutScreen);
                expect(checkout, findsOneWidget);
                expect(
                  tester.takeException(),
                  isNull,
                  reason: 'Checkout layout',
                );
                Navigator.of(tester.element(checkout)).pop();
                await tester.pumpAndSettle();
              }
              Navigator.of(tester.element(destination)).pop();
              await tester.pumpAndSettle();
            }
          },
        );
      }
    }
  }
}

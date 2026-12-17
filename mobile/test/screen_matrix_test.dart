import 'package:bloombite/main.dart';
import 'package:bloombite/features/account/account_screen.dart';
import 'package:bloombite/features/account/addresses_screen.dart';
import 'package:bloombite/features/account/settings_screen.dart';
import 'package:bloombite/features/account/help_screen.dart';
import 'package:bloombite/features/account/payment_methods_screen.dart';
import 'package:bloombite/features/account/favorites_screen.dart';
import 'package:bloombite/features/commerce/restaurant_screen.dart';
import 'package:bloombite/features/commerce/restaurant_info.dart';
import 'package:bloombite/features/commerce/cart_screen.dart';
import 'package:bloombite/features/commerce/checkout_screen.dart';
import 'package:bloombite/features/commerce/checkout_result_screen.dart';
import 'package:bloombite/features/commerce/coupons_screen.dart';
import 'package:bloombite/features/commerce/product_screen.dart';
import 'package:bloombite/features/discovery/categories_screen.dart';
import 'package:bloombite/features/discovery/no_results_screen.dart';
import 'package:bloombite/features/discovery/offline_screen.dart';
import 'package:bloombite/features/discovery/pizza_screen.dart';
import 'package:bloombite/features/discovery/search_screen.dart';
import 'package:bloombite/features/home/home_screen.dart';
import 'package:bloombite/features/onboarding/onboarding.dart';
import 'package:bloombite/features/onboarding/demo_auth_screen.dart';
import 'package:bloombite/features/onboarding/home_loading.dart';
import 'package:bloombite/features/onboarding/location_screen.dart';
import 'package:bloombite/features/orders/orders_screen.dart';
import 'package:bloombite/features/orders/order_details_screen.dart';
import 'package:bloombite/features/orders/tracking_screen.dart';
import 'package:bloombite/features/orders/notifications_screen.dart';
import 'package:bloombite/features/orders/rate_order_screen.dart';
import 'package:bloombite/features/orders/order_status_screens.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

const boards = <String, Type>{
  'home': HomeScreen,
  'welcome': WelcomeSplash,
  'onboarding-restaurants': WelcomeSlide,
  'onboarding-customize': WelcomeSlide,
  'onboarding-delivery': WelcomeSlide,
  'location': WelcomeLocation,
  'location-out-of-coverage': WelcomeLocation,
  'sign-in': DemoAuthScreen,
  'register': DemoAuthScreen,
  'forgot-password': DemoAuthScreen,
  'otp': DemoAuthScreen,
  'new-password': DemoAuthScreen,
  'home-loading': WelcomeHomeLoading,
  'offline': OfflineScreen,
  'search': SearchScreen,
  'no-results': NoResultsScreen,
  'categories': CategoriesScreen,
  'pizza': PizzaScreen,
  'product': ProductScreen,
  'restaurant': RestaurantScreen,
  'restaurant-about': RestaurantInfoScreen,
  'restaurant-reviews': RestaurantInfoScreen,
  'cart': CartScreen,
  'cart-empty': CartScreen,
  'checkout': CheckoutScreen,
  'order-confirmed': CheckoutResultScreen,
  'orders': OrdersScreen,
  'order-details': OrderDetailsScreen,
  'orders-empty': EmptyOrdersScreen,
  'order-cancelled': OrderCancelledScreen,
  'tracking': TrackingScreen,
  'rate-order': RateOrderScreen,
  'notifications': NotificationsScreen,
  'account': AccountScreen,
  'edit-profile': EditProfileScreen,
  'favorites': FavoritesScreen,
  'favorites-empty': EmptyFavoritesScreen,
  'addresses': AddressesScreen,
  'add-address': AddressMapPreviewScreen,
  'payment-methods': PaymentMethodsScreen,
  'add-card': PaymentCardPreviewScreen,
  'coupons': CouponsScreen,
  'help': HelpScreen,
  'settings': SettingsScreen,
  'language': LanguageScreen,
};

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
    Size(1024, 768),
    Size(1440, 900),
    Size(2560, 1440),
  ];
  for (final entry in boards.entries) {
    for (final (english, dark) in [
      (false, false),
      (true, false),
      (false, true),
      (true, true),
    ]) {
      for (final size in sizes) {
        final board = entry.key;
        final label =
            '${english ? 'en' : 'ar'}-${dark ? 'dark' : 'light'} ${size.width.toInt()}';
        testWidgets('$board $label', (tester) async {
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = size;
          addTearDown(tester.view.resetDevicePixelRatio);
          addTearDown(tester.view.resetPhysicalSize);
          await tester.pumpWidget(
            BloomBiteApp(
              english: english,
              dark: dark,
              preview: true,
              previewBoard: board,
            ),
          );
          await tester.pump();
          await tester.pump(const Duration(milliseconds: 450));
          expect(tester.takeException(), isNull, reason: '$board $label');
          expect(find.byType(entry.value), findsOneWidget);
          final key = switch (board) {
            'home' => 'desktop-home-discovery',
            'product' => 'desktop-product-columns',
            'categories' => 'desktop-category-columns',
            'account' => 'desktop-account-grid',
            'tracking' => 'desktop-tracking-columns',
            'rate-order' => 'desktop-rating-columns',
            'orders' => 'desktop-order-grid',
            'cart' || 'checkout' => 'desktop-cart-columns',
            _ => null,
          };
          if (key != null) {
            expect(
              find.byKey(ValueKey(key)),
              size.width >= 1024 ? findsOneWidget : findsNothing,
            );
          }
        });
      }
    }
  }
}

import 'package:bloombite/features/account/favorites_screen.dart';
import 'package:bloombite/features/account/payment_methods_screen.dart';
import 'package:bloombite/features/account/help_screen.dart';
import 'package:bloombite/features/orders/order_status_screens.dart';
import 'package:bloombite/features/orders/notifications_screen.dart';
import 'package:bloombite/features/orders/rate_order_screen.dart';
import 'package:bloombite/features/orders/order_details_screen.dart';
import 'package:bloombite/features/orders/tracking_screen.dart';
import 'package:bloombite/features/orders/orders_screen.dart';
import 'package:bloombite/features/commerce/checkout_screen.dart';
import 'package:bloombite/features/commerce/checkout_result_screen.dart';
import 'package:bloombite/features/commerce/cart_screen.dart';
import 'package:bloombite/features/commerce/demo_cart.dart';
import 'package:bloombite/features/commerce/product_screen.dart';
import 'package:bloombite/features/commerce/restaurant_screen.dart';
import 'package:bloombite/features/account/account_screen.dart';
import 'package:bloombite/features/account/addresses_screen.dart';
import 'package:bloombite/features/account/settings_screen.dart';
import 'package:bloombite/features/account/account_shell.dart';
import 'package:bloombite/features/commerce/coupons_screen.dart';
import 'package:bloombite/features/commerce/restaurant_info.dart';
import 'package:bloombite/features/discovery/pizza_filters.dart';
import 'package:bloombite/features/discovery/pizza_screen.dart';
import 'package:bloombite/design/bloom_design.dart';
import "package:bloombite/features/discovery/categories_screen.dart";
import "package:bloombite/features/discovery/search_screen.dart";
import 'package:bloombite/features/home/home_screen.dart';
import 'package:bloombite/features/home/home_feed.dart';
import 'package:bloombite/features/onboarding/onboarding.dart';
import 'package:bloombite/features/onboarding/home_loading.dart';
import 'package:bloombite/features/onboarding/demo_auth_screen.dart';
import 'package:bloombite/features/discovery/offline_screen.dart';
import 'package:bloombite/features/onboarding/location_screen.dart';
import 'package:bloombite/main.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets(
    'Light English notifications follow both source entry points and rating',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(const BloomBiteApp(english: true, preview: true));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('Notifications'));
      await tester.pumpAndSettle();
      expect(find.byType(NotificationsScreen), findsOneWidget);
      await tester.tap(find.text('Preview tracking'));
      await tester.pumpAndSettle();
      expect(find.byType(TrackingScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('Back'));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('Back'));
      await tester.pumpAndSettle();
      expect(find.byType(HomeScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('Account'));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('Notifications'));
      await tester.pumpAndSettle();
      expect(find.byType(NotificationsScreen), findsOneWidget);
      final rating = find.bySemanticsLabel('Preview rating');
      await tester.ensureVisible(rating);
      await tester.tap(rating);
      await tester.pumpAndSettle();
      expect(find.byType(RateOrderScreen), findsOneWidget);
      expect(find.text('4 out of 5 stars'), findsOneWidget);
      await tester.tap(find.text('Done'));
      await tester.pumpAndSettle();
      expect(find.byType(NotificationsScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('Back'));
      await tester.pumpAndSettle();
      expect(find.byType(AccountScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
  for (final english in [false, true]) {
    for (final dark in [false, true]) {
      for (final size in [const Size(280, 653), const Size(1440, 900)]) {
        testWidgets(
          'Sample inbox filters and restores selection $english $dark $size',
          (tester) async {
            await tester.binding.setSurfaceSize(size);
            addTearDown(() => tester.binding.setSurfaceSize(null));
            await tester.pumpWidget(
              BloomBiteApp(english: english, dark: dark, preview: true),
            );
            await tester.pumpAndSettle();
            Future<void> tap(String label) async {
              final finder = find.bySemanticsLabel(label);
              expect(finder, findsOneWidget);
              await tester.ensureVisible(finder);
              await tester.tap(finder);
              await tester.pumpAndSettle();
            }

            final notifications = english ? 'Notifications' : 'الإشعارات';
            final order = english ? 'Orders' : 'الطلبات';
            final offers = english ? 'Offers' : 'العروض';
            final account = english ? 'Account' : 'الحساب';
            final all = english ? 'All' : 'الكل';
            final tracking = english ? 'Preview tracking' : 'معاينة التتبع';
            final rating = english ? 'Preview rating' : 'معاينة التقييم';
            final receipt = english
                ? 'Sample payment receipt'
                : 'إيصال دفع تجريبي';
            final offer = english
                ? 'Restaurant offer example'
                : 'مثال لعرض مطعم';
            final signIn = english
                ? 'Sign-in alert example'
                : 'مثال لتنبيه تسجيل الدخول';
            final back = english ? 'Back' : 'رجوع';
            await tap(notifications);
            expect(
              find.text(english ? 'Sample notifications' : 'إشعارات تجريبية'),
              findsOneWidget,
            );
            expect(
              find.bySemanticsLabel(english ? 'Unread' : 'غير مقروء'),
              findsNothing,
            );
            await tap(offers);
            expect(find.text(offer), findsOneWidget);
            expect(find.text(receipt), findsNothing);
            expect(find.text(signIn), findsNothing);
            expect(find.bySemanticsLabel(tracking), findsNothing);
            await tap(account);
            expect(find.text(signIn), findsOneWidget);
            expect(find.text(offer), findsNothing);
            await tap(order);
            expect(find.text(receipt), findsOneWidget);
            expect(find.text(signIn), findsNothing);
            await tap(tracking);
            expect(find.byType(TrackingScreen), findsOneWidget);
            await tap(back);
            expect(find.byType(NotificationsScreen), findsOneWidget);
            expect(find.text(receipt), findsOneWidget);
            expect(find.text(offer), findsNothing);
            await tap(rating);
            expect(find.byType(RateOrderScreen), findsOneWidget);
            expect(
              find.text(
                english ? 'Read-only rating example' : 'تقييم تجريبي للعرض فقط',
              ),
              findsOneWidget,
            );
            expect(find.byType(EditableText), findsNothing);
            expect(
              find.bySemanticsLabel(
                english ? 'Submit review' : 'إرسال التقييم',
              ),
              findsNothing,
            );
            await tap(english ? 'Done' : 'تم');
            expect(find.byType(NotificationsScreen), findsOneWidget);
            expect(find.text(receipt), findsOneWidget);
            expect(find.text(offer), findsNothing);
            await tap(rating);
            await tap(back);
            expect(find.byType(NotificationsScreen), findsOneWidget);
            expect(find.text(receipt), findsOneWidget);
            await tap(all);
            expect(find.text(receipt), findsOneWidget);
            await tester.scrollUntilVisible(find.text(offer), 90);
            expect(find.text(offer), findsOneWidget);
            await tap(back);
            expect(find.byType(HomeScreen), findsOneWidget);
            expect(tester.takeException(), isNull);
          },
        );
      }
    }
  }

  for (final english in [true, false]) {
    testWidgets('Offline preview only retries to source Home $english', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        BloomBiteApp(
          english: english,
          dark: true,
          preview: true,
          previewBoard: 'offline',
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(OfflineScreen), findsOneWidget);
      expect(
        find.text(
          english ? 'No internet connection' : 'لا يوجد اتصال بالإنترنت',
        ),
        findsOneWidget,
      );
      await tester.tap(find.text(english ? 'Try again' : 'إعادة المحاولة'));
      await tester.pumpAndSettle();
      expect(find.byType(OfflineScreen), findsNothing);
      expect(find.byType(HomeScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
  testWidgets('Arabic light Offline preview retries to source Home', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      const BloomBiteApp(
        english: false,
        dark: false,
        preview: true,
        previewBoard: 'offline',
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(OfflineScreen), findsOneWidget);
    expect(find.text('لا يوجد اتصال بالإنترنت'), findsOneWidget);
    await tester.tap(find.text('إعادة المحاولة'));
    await tester.pumpAndSettle();
    expect(find.byType(OfflineScreen), findsNothing);
    expect(find.byType(HomeScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets('English light Offline preview retries to source Home', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      const BloomBiteApp(
        english: true,
        dark: false,
        preview: true,
        previewBoard: 'offline',
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byType(OfflineScreen), findsOneWidget);
    expect(find.text('No internet connection'), findsOneWidget);
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.byType(OfflineScreen), findsNothing);
    expect(find.byType(HomeScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets(
    'English Light recovery and Loading follow the source tap routes',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        const BloomBiteApp(
          english: true,
          preview: true,
          previewBoard: 'location',
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue to demo sign-in'));
      await tester.pumpAndSettle();
      expect(find.text('Welcome back!'), findsOneWidget);
      expect(find.byType(EditableText), findsNothing);
      await tester.tap(find.text('Forgot password?'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Send verification code'));
      await tester.pumpAndSettle();
      expect(find.text('Enter verification code'), findsOneWidget);
      // The Light source OTP board's Edit email link returns to Forgot.
      await tester.tap(find.text('Edit email'));
      await tester.pumpAndSettle();
      expect(find.text('Forgot password?'), findsOneWidget);
      await tester.tap(find.text('Send verification code'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Verify'));
      await tester.pumpAndSettle();
      expect(find.text('New password'), findsWidgets);
      expect(find.byType(EditableText), findsNothing);
      await tester.tap(find.text('Save password'));
      await tester.pumpAndSettle();
      expect(find.text('Welcome back!'), findsOneWidget);
      await tester.tap(find.text('Sign in'));
      await tester.pumpAndSettle();
      expect(find.byType(WelcomeHomeLoading), findsOneWidget);
      // The English Light Loading board (357:1529) is static in the source;
      // its tap opens the Offline fixture (357:3215) instead.
      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();
      expect(find.byType(WelcomeHomeLoading), findsOneWidget);
      await tester.tapAt(const Offset(195, 310));
      await tester.pumpAndSettle();
      expect(find.byType(OfflineScreen), findsOneWidget);
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(find.byType(OfflineScreen), findsNothing);
      expect(find.byType(HomeScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets('English Dark auth stays read-only like the captured boards', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      const BloomBiteApp(
        english: true,
        dark: true,
        preview: true,
        previewBoard: 'location',
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue to demo sign-in'));
    await tester.pumpAndSettle();
    expect(find.text('Welcome back!'), findsOneWidget);
    expect(find.byType(EditableText), findsNothing);
    for (final text in ['Forgot password?', 'Sign in']) {
      await tester.tap(find.text(text));
      await tester.pumpAndSettle();
      expect(find.text('Welcome back!'), findsOneWidget);
      expect(find.byType(WelcomeHomeLoading), findsNothing);
    }
    await tester.tap(find.text('New to BloomBite?  Create an account'));
    await tester.pumpAndSettle();
    expect(find.text('Welcome back!'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets(
    'Dark Arabic auth views are read only and direct previews pop back',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        const BloomBiteApp(dark: true, preview: true, previewBoard: 'register'),
      );
      await tester.pumpAndSettle();
      expect(find.text('حساب جديد، أكل أطيب!'), findsOneWidget);
      expect(find.byType(EditableText), findsNothing);
      await tester.tap(find.text('إنشاء حساب'));
      await tester.pumpAndSettle();
      expect(find.text('حساب جديد، أكل أطيب!'), findsOneWidget);
      // The captured Dark boards leave Back inactive; the pushed direct
      // preview just returns to the demo behind it.
      await tester.tap(find.bySemanticsLabel('رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(DemoAuthScreen), findsNothing);
      expect(find.byType(HomeScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets('Dark profile Log out opens a demo without changing data', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      const BloomBiteApp(english: true, dark: true, preview: true),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('Account'));
    await tester.pumpAndSettle();
    await tester.drag(find.byType(ListView).first, const Offset(0, -180));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Settings'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Log out'));
    await tester.tap(find.text('Log out'));
    await tester.pumpAndSettle();
    expect(find.text('Welcome back!'), findsOneWidget);
    expect(find.byType(EditableText), findsNothing);
    expect(tester.takeException(), isNull);
  });
  for (final english in [false, true]) {
    for (final dark in [false, true]) {
      testWidgets('Profile menu matches its source $english / $dark', (
        tester,
      ) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(english: english, dark: dark, preview: true),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.bySemanticsLabel(english ? 'Account' : 'حسابي'));
        await tester.pumpAndSettle();
        final account = find.byType(AccountScreen);
        final scrollable = find.descendant(
          of: account,
          matching: find.byType(Scrollable),
        );
        const routes = [
          ('طلباتي', 'My orders', OrdersScreen),
          ('العناوين', 'Addresses', AddressesScreen),
          ('طرق الدفع', 'Payment methods', PaymentMethodsScreen),
          ('العروض والكوبونات', 'Offers & coupons', CouponsScreen),
          ('الإشعارات', 'Notifications', NotificationsScreen),
          ('الإعدادات', 'Settings', SettingsScreen),
          ('المساعدة والدعم', 'Help & support', HelpScreen),
        ];
        for (final (ar, en, destination) in routes) {
          final label = english ? en : ar;
          final row = find.descendant(of: account, matching: find.text(label));
          await tester.scrollUntilVisible(row, 160, scrollable: scrollable);
          await Scrollable.ensureVisible(tester.element(row), alignment: .3);
          await tester.pumpAndSettle();
          await tester.tap(row);
          await tester.pumpAndSettle();
          expect(find.byType(destination), findsOneWidget, reason: label);
          await tester.binding.handlePopRoute();
          await tester.pumpAndSettle();
          expect(account, findsOneWidget, reason: 'Back from $label');
        }
        expect(tester.takeException(), isNull);
      });
    }
  }

  testWidgets('English Light profile routes match the source boards', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const BloomBiteApp(english: true, preview: true));
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('Account'));
    await tester.pumpAndSettle();
    expect(find.text('Total orders'), findsOneWidget);
    final totalOrders = find.ancestor(
      of: find.text('Total orders'),
      matching: find.byType(BloomAction),
    );
    expect(tester.widget<BloomAction>(totalOrders).onTap, isNull);
    await tester.tap(find.text('Sample addresses'));
    await tester.pumpAndSettle();
    expect(find.byType(AddressesScreen), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Back'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Favorites'));
    await tester.pumpAndSettle();
    expect(find.byType(FavoritesScreen), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Back'));
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('Edit profile'));
    await tester.pumpAndSettle();
    expect(find.byType(EditProfileScreen), findsOneWidget);
    expect(find.byType(EditableText), findsNothing);
    await tester.tap(find.text('Save changes'));
    await tester.pumpAndSettle();
    expect(find.byType(AccountScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('English Light Log out opens the local splash only', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const BloomBiteApp(english: true, preview: true));
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('Account'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Settings'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Settings'), warnIfMissed: false);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Delete account'));
    await tester.tap(find.text('Delete account'));
    await tester.pumpAndSettle();
    expect(find.byType(SettingsScreen), findsOneWidget);
    await tester.tap(find.text('Log out'));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 4));
    expect(find.byType(WelcomeSplash), findsOneWidget);
    expect(find.byType(EditableText), findsNothing);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.byType(SettingsScreen), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Back'));
    await tester.pumpAndSettle();
    expect(find.bySemanticsLabel('Cart (2)'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  for (final english in [false, true]) {
    for (final dark in [false, true]) {
      for (final size in [const Size(280, 653), const Size(1440, 900)]) {
        testWidgets(
          'Tracking map keeps shared route coordinates $english $dark $size',
          (tester) async {
            await tester.binding.setSurfaceSize(size);
            addTearDown(() => tester.binding.setSurfaceSize(null));
            await tester.pumpWidget(
              BloomBiteApp(
                english: english,
                dark: dark,
                preview: true,
                previewBoard: 'tracking',
              ),
            );
            await tester.pumpAndSettle();
            final map = tester.getRect(
              find.byKey(const ValueKey('tracking-map-canvas')),
            );
            for (final (pin, x, y) in [
              ('restaurant', 87, 91),
              ('rider', 221, 224),
              ('destination', 301, 409),
            ]) {
              final center = tester.getCenter(
                find.byKey(ValueKey('tracking-pin-$pin')),
              );
              expect(
                (center.dx - map.left) / map.width,
                closeTo(x / 390, .001),
              );
              expect(
                (center.dy - map.top) / map.height,
                closeTo(y / 460, .001),
              );
            }
            expect(tester.takeException(), isNull);
          },
        );
      }
    }
  }

  for (final (english, dark) in [(true, false), (true, true), (false, true)]) {
    testWidgets('Home Loading follows its source tap route $english $dark', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        BloomBiteApp(
          english: english,
          dark: dark,
          preview: true,
          previewBoard: 'home-loading',
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 1500));
      expect(find.byType(WelcomeHomeLoading), findsOneWidget);
      // No source Loading board auto-routes; the captured frames are static.
      await tester.pump(const Duration(seconds: 2));
      await tester.pumpAndSettle();
      expect(find.byType(WelcomeHomeLoading), findsOneWidget);
      await tester.tapAt(const Offset(195, 310));
      await tester.pumpAndSettle();
      if (english && !dark) {
        // English Light 357:1529 opens its Offline fixture on tap.
        expect(find.byType(OfflineScreen), findsOneWidget);
        await tester.tap(find.text('Try again'));
        await tester.pumpAndSettle();
        expect(find.byType(OfflineScreen), findsNothing);
        expect(find.byType(HomeScreen), findsOneWidget);
      } else {
        // Both Dark Loading boards (338:1583, 342:2246) are fully static.
        expect(find.byType(OfflineScreen), findsNothing);
        expect(find.byType(WelcomeHomeLoading), findsOneWidget);
      }
      expect(tester.takeException(), isNull);
    });
  }
  testWidgets(
    'English Light Welcome is static, and Next follows the source boards',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        const BloomBiteApp(
          english: true,
          preview: true,
          previewBoard: 'welcome',
        ),
      );
      await tester.pump();
      // The English Light splash (357:921) has no timed advance in the source.
      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();
      expect(find.byType(WelcomeSplash), findsOneWidget);
      expect(find.text('All your restaurants in one place'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets('English Light intro Next chain follows the source boards', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      const BloomBiteApp(
        english: true,
        preview: true,
        previewBoard: 'onboarding-restaurants',
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('All your restaurants in one place'), findsOneWidget);
    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();
    expect(find.text('Your meal, your way'), findsOneWidget);
    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();
    expect(find.text('Delicious food, delivered with ease'), findsOneWidget);
    await tester.tap(find.text("Let's start"));
    await tester.pumpAndSettle();
    expect(find.byType(WelcomeLocation), findsOneWidget);
    await tester.tap(find.text('View sample addresses'));
    await tester.pumpAndSettle();
    expect(find.byType(AddressesScreen), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Back'));
    await tester.pumpAndSettle();
    expect(find.byType(WelcomeLocation), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Arabic Dark intro keeps the captured inactive controls', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      const BloomBiteApp(
        dark: true,
        preview: true,
        previewBoard: 'onboarding-customize',
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('وجبتك المفضلة على كيفك'), findsOneWidget);
    await tester.tap(find.text('التالي'));
    await tester.tap(find.text('تخطي'));
    await tester.pumpAndSettle();
    expect(find.text('وجبتك المفضلة على كيفك'), findsOneWidget);
    expect(find.byType(WelcomeLocation), findsNothing);
  });

  for (final (english, dark) in [
    (false, false),
    (true, false),
    (false, true),
    (true, true),
  ]) {
    testWidgets('Location and coverage are local previews $english/$dark', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      for (final outside in [false, true]) {
        await tester.pumpWidget(
          BloomBiteApp(
            key: ValueKey(outside),
            english: english,
            dark: dark,
            preview: true,
            previewBoard: outside ? 'location-out-of-coverage' : 'location',
          ),
        );
        await tester.pumpAndSettle();
        final heading = outside
            ? (english ? 'Coverage preview' : 'معاينة التغطية')
            : (english ? 'Location preview' : 'معاينة الموقع');
        expect(find.text(heading), findsOneWidget);
        expect(
          find.text(english ? 'Notify me when available' : 'أعلمني عند التوفر'),
          findsNothing,
        );
        expect(
          find.text(
            english ? 'Use my current location' : 'استخدم موقعي الحالي',
          ),
          findsNothing,
        );
        final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
        final map = find.bySemanticsLabel(
          english ? 'View sample addresses' : 'عرض عناوين تجريبية',
        );
        final signIn = find.bySemanticsLabel(
          english
              ? 'Continue to demo sign-in'
              : 'متابعة إلى تسجيل الدخول التجريبي',
        );
        await tester.ensureVisible(map);
        await tester.pumpAndSettle();
        await tester.tap(map);
        await tester.pumpAndSettle();
        expect(find.byType(AddressesScreen), findsOneWidget);
        await tester.tap(back);
        await tester.pumpAndSettle();
        expect(find.text(heading), findsOneWidget);
        if (outside) {
          expect(signIn, findsNothing);
        } else {
          await tester.ensureVisible(signIn);
          await tester.pumpAndSettle();
          await tester.tap(signIn);
          await tester.pumpAndSettle();
          expect(find.byType(DemoAuthScreen), findsOneWidget);
          expect(find.byType(EditableText), findsNothing);
          Navigator.of(tester.element(find.byType(DemoAuthScreen))).pop();
          await tester.pumpAndSettle();
          expect(find.text(heading), findsOneWidget);
        }
        await tester.tap(back);
        await tester.pumpAndSettle();
        expect(find.byType(HomeScreen), findsOneWidget);
        expect(tester.takeException(), isNull);
      }
    });
    testWidgets(
      'Short Location preview keeps both actions visible $english/$dark',
      (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(667, 375);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);
        await tester.pumpWidget(
          BloomBiteApp(
            english: english,
            dark: dark,
            preview: true,
            previewBoard: 'location',
          ),
        );
        await tester.pumpAndSettle();
        final actions = english
            ? ['View sample addresses', 'Continue to demo sign-in']
            : ['عرض عناوين تجريبية', 'متابعة إلى تسجيل الدخول التجريبي'];
        for (final label in actions) {
          final bounds = tester.getRect(find.bySemanticsLabel(label));
          expect(bounds.top, greaterThan(90));
          expect(bounds.bottom, lessThanOrEqualTo(375));
        }
        expect(tester.takeException(), isNull);
      },
    );
  }

  for (final (english, dark) in [
    (false, false),
    (true, false),
    (false, true),
    (true, true),
  ]) {
    testWidgets('Favorites routes only matching dishes $english/$dark', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        BloomBiteApp(english: english, dark: dark, preview: true),
      );
      await tester.pumpAndSettle();
      Future<void> tap(Finder finder) async {
        await tester.ensureVisible(finder);
        await tester.pumpAndSettle();
        await tester.tap(finder);
        await tester.pumpAndSettle();
      }

      final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
      await tap(find.bySemanticsLabel(english ? 'Account' : 'حسابي'));
      await tap(find.text(english ? 'Favorites' : 'المفضلة'));
      expect(find.byType(FavoritesScreen), findsOneWidget);
      await tap(find.text(english ? 'Italiano Restaurant' : 'مطعم إيطاليانو'));
      expect(find.byType(RestaurantScreen), findsNothing);
      await tap(find.text(english ? 'Pasta Alfredo' : 'باستا ألفريدو'));
      expect(find.byType(ProductScreen), findsNothing);
      expect(find.byType(EmptyFavoritesScreen), findsNothing);
      expect(find.text(english ? 'Preview only' : 'معاينة فقط'), findsWidgets);
      await tap(
        find.bySemanticsLabel(
          english
              ? 'Customize Margherita Pizza'
              : 'اختيار إضافات بيتزا مارغريتا',
        ),
      );
      expect(find.byType(ProductScreen), findsOneWidget);
      expect(
        find.text(english ? 'Margherita Pizza' : 'بيتزا مارغريتا'),
        findsOneWidget,
      );
      await tap(back);
      await tap(
        find.bySemanticsLabel(
          english ? 'Add Classic Burger to cart' : 'أضف برجر كلاسيك إلى السلة',
        ),
      );
      final cart = tester.widget<CartScreen>(find.byType(CartScreen)).cart;
      expect(cart.count, 3);
      expect(cart.total, 77);
      expect(
        cart.items.singleWhere((item) => item.dish == DemoDish.burger).quantity,
        2,
      );
      await tap(back);
      expect(find.byType(FavoritesScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
  for (final (english, dark) in [(true, false), (true, true), (false, true)]) {
    testWidgets('Empty Favorites opens All Categories $english $dark', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        BloomBiteApp(
          english: english,
          dark: dark,
          preview: true,
          previewBoard: 'favorites-empty',
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(EmptyFavoritesScreen), findsOneWidget);
      await tester.tap(find.text(english ? 'Discover meals' : 'اكتشف الوجبات'));
      await tester.pumpAndSettle();
      expect(find.byType(CategoriesScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(EmptyFavoritesScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(FavoritesScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  for (final (english, dark) in [
    (false, false),
    (true, false),
    (true, true),
    (false, true),
  ]) {
    for (final size in [const Size(280, 653), const Size(1440, 900)]) {
      testWidgets(
        'Sample payment methods and card preview $english/$dark $size',
        (tester) async {
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = size;
          addTearDown(tester.view.resetDevicePixelRatio);
          addTearDown(tester.view.resetPhysicalSize);
          await tester.pumpWidget(
            BloomBiteApp(english: english, dark: dark, preview: true),
          );
          await tester.pumpAndSettle();
          Future<void> tap(Finder target) async {
            await tester.ensureVisible(target);
            await tester.pumpAndSettle();
            await tester.tap(target);
            await tester.pumpAndSettle();
          }

          await tap(find.bySemanticsLabel(english ? 'Account' : 'حسابي'));
          final route = find.text(english ? 'Payment methods' : 'طرق الدفع');
          if (route.evaluate().isEmpty) {
            await tester.scrollUntilVisible(
              route,
              150,
              scrollable: find.byType(Scrollable).last,
            );
          }
          await tap(route);
          final list = find.byType(PaymentMethodsScreen);
          final mark = find.text('Visa •••• 4821');
          final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
          expect(list, findsOneWidget);
          expect(mark, findsOneWidget);
          expect(find.text(english ? 'Top up' : 'شحن'), findsNothing);
          expect(
            find.text(english ? 'Add new card' : 'إضافة بطاقة جديدة'),
            findsNothing,
          );
          final preview = find.text(
            english
                ? 'View masked card example'
                : 'عرض نموذج بطاقة مخفية البيانات',
          );
          await tap(preview);
          expect(find.byType(PaymentCardPreviewScreen), findsOneWidget);
          expect(find.text('•••• 4821'), findsOneWidget);
          expect(find.byType(EditableText), findsNothing);
          expect(find.byType(AccountFixtureField), findsNothing);
          expect(
            find.text(english ? 'Save card' : 'حفظ البطاقة'),
            findsNothing,
          );
          await tap(back);
          expect(list, findsOneWidget);
          expect(mark, findsOneWidget);
          await tap(back);
          expect(find.byType(AccountScreen), findsOneWidget);
          expect(tester.takeException(), isNull);
        },
      );
    }
  }

  for (final (english, dark) in [
    (false, false),
    (true, false),
    (true, true),
    (false, true),
  ]) {
    testWidgets(
      'Demo FAQ toggles and preserves its order entry $english $dark',
      (tester) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(english: english, dark: dark, preview: true),
        );
        await tester.pumpAndSettle();
        Future<void> tap(Finder target) async {
          await tester.ensureVisible(target);
          await tester.pumpAndSettle();
          await tester.tap(target);
          await tester.pumpAndSettle();
        }

        await tap(find.bySemanticsLabel(english ? 'Orders' : 'الطلبات'));
        await tap(find.text(english ? 'Order details' : 'تفاصيل الطلب').first);
        await tap(
          !english && !dark
              ? find.bySemanticsLabel('المساعدة')
              : find.text(english ? 'Get help with order' : 'مساعدة في الطلب'),
        );
        expect(find.byType(HelpScreen), findsOneWidget);
        expect(
          find.text(english ? 'Live chat' : 'محادثة مباشرة'),
          findsNothing,
        );
        expect(find.text('8001234567'), findsNothing);
        final cart = find.text(
          english ? 'Open demo cart' : 'افتح السلة التجريبية',
        );
        final order = find.text(
          english
              ? 'Can I place an order or pay?'
              : 'هل يمكنني الطلب أو الدفع؟',
        );
        final tracking = find.text(
          english ? 'Is order tracking live?' : 'هل التتبّع مباشر؟',
        );
        final trackingLink = find.text(
          english ? 'View sample tracking' : 'عرض مثال للتتبّع',
        );
        final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
        expect(cart, findsOneWidget);
        await tap(order);
        expect(cart, findsNothing);
        await tap(order);
        await tap(cart);
        expect(find.byType(CartScreen), findsOneWidget);
        await tap(back);
        await tap(tracking);
        expect(cart, findsNothing);
        await tap(trackingLink);
        expect(find.byType(TrackingScreen), findsOneWidget);
        await tap(back);
        expect(trackingLink, findsOneWidget);
        await tap(back);
        expect(find.byType(OrderDetailsScreen), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  }

  for (final english in [false, true]) {
    for (final dark in [false, true]) {
      for (final size in [const Size(280, 653), const Size(1440, 900)]) {
        testWidgets(
          'Demo FAQ address and refund answers $english/$dark $size',
          (tester) async {
            tester.view.devicePixelRatio = 1;
            tester.view.physicalSize = size;
            addTearDown(tester.view.resetDevicePixelRatio);
            addTearDown(tester.view.resetPhysicalSize);
            await tester.pumpWidget(
              BloomBiteApp(
                english: english,
                dark: dark,
                preview: true,
                previewBoard: 'help',
              ),
            );
            await tester.pumpAndSettle();
            final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
            final address = find.text(
              english ? 'Can I save an address?' : 'هل يمكنني حفظ عنوان؟',
            );
            final addressLink = find.text(
              english ? 'View sample addresses' : 'عرض عناوين تجريبية',
            );
            final refund = find.text(
              english
                  ? 'Can I cancel an order or get a refund?'
                  : 'هل توجد إلغاءات أو مبالغ مستردة؟',
            );
            Future<void> tap(Finder target) async {
              await tester.ensureVisible(target);
              await tester.pumpAndSettle();
              await tester.tap(target);
              await tester.pumpAndSettle();
            }

            await tap(address);
            await tap(addressLink);
            expect(find.byType(AddressesScreen), findsOneWidget);
            await tap(back);
            expect(addressLink, findsOneWidget);
            await tap(refund);
            final answer = find.textContaining(
              english
                  ? 'There are no real orders'
                  : 'لا توجد طلبات أو دفعات حقيقية',
            );
            expect(answer, findsOneWidget);
            expect(addressLink, findsNothing);
            await tap(refund);
            expect(answer, findsNothing);
            expect(tester.takeException(), isNull);
          },
        );
      }
    }
  }

  for (final (board, heading, action) in [
    ('orders-empty', 'لا توجد طلبات بعد', 'اطلب الآن'),
    ('order-cancelled', 'تم إلغاء طلبك', 'العودة إلى الرئيسية'),
    ('rate-order', 'معاينة التقييم', 'تم'),
  ]) {
    testWidgets('Direct Arabic light order fixture $board', (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(BloomBiteApp(preview: true, previewBoard: board));
      await tester.pumpAndSettle();
      expect(find.text(heading), findsOneWidget);
      if (board == 'orders-empty') {
        await tester.tap(find.bySemanticsLabel('السلة (2)'));
        await tester.pumpAndSettle();
        expect(find.byType(CartScreen), findsOneWidget);
        await tester.binding.handlePopRoute();
        await tester.pumpAndSettle();
        expect(find.byType(EmptyOrdersScreen), findsOneWidget);
      } else if (board == 'order-cancelled') {
        expect(
          find.bySemanticsLabel(
            'هذه شاشة تجريبية. لم يُلغَ أي طلب ولا يوجد مبلغ مسترد.',
          ),
          findsOneWidget,
        );
        await tester.tap(find.text('عرض المساعدة التجريبية'));
        await tester.pumpAndSettle();
        expect(find.byType(HelpScreen), findsOneWidget);
        await tester.tap(find.bySemanticsLabel('رجوع'));
        await tester.pumpAndSettle();
        expect(find.byType(OrderCancelledScreen), findsOneWidget);
      } else {
        expect(find.text('٤ من ٥ نجوم'), findsOneWidget);
        expect(find.text('تقييم التوصيل'), findsOneWidget);
        expect(find.byType(EditableText), findsNothing);
      }
      await tester.tap(find.text(action));
      await tester.pumpAndSettle();
      expect(find.byType(HomeScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('الطلبات'));
      await tester.pumpAndSettle();
      expect(find.text('#258741'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('English Light Completed opens the No orders fixture', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const BloomBiteApp(english: true, preview: true));
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('Orders'));
    await tester.pumpAndSettle();
    for (final label in ['Preparing', 'Out for delivery']) {
      await tester.tap(find.bySemanticsLabel(label).first);
      await tester.pumpAndSettle();
      expect(find.text('#258741'), findsOneWidget);
    }
    final completed = find.bySemanticsLabel('Completed');
    Future<void> openEmpty() async {
      await tester.ensureVisible(completed);
      await tester.pumpAndSettle();
      await tester.tap(completed);
      await tester.pumpAndSettle();
      expect(find.text('No orders yet'), findsOneWidget);
    }

    await openEmpty();
    await tester.tap(find.bySemanticsLabel('Back'));
    await tester.pumpAndSettle();
    expect(find.text('#258741'), findsOneWidget);
    await openEmpty();
    await tester.tap(find.bySemanticsLabel('Cart (2)'));
    await tester.pumpAndSettle();
    expect(find.byType(CartScreen), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.byType(EmptyOrdersScreen), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Account'));
    await tester.pumpAndSettle();
    expect(find.byType(AccountScreen), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Order now'));
    await tester.pumpAndSettle();
    expect(find.byType(HomeScreen), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Orders'));
    await tester.pumpAndSettle();
    expect(find.text('#258741'), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Notifications'));
    await tester.pumpAndSettle();
    expect(find.byType(NotificationsScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'English light Cancelled has only local Help and Home destinations',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        const BloomBiteApp(
          english: true,
          preview: true,
          previewBoard: 'order-cancelled',
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.bySemanticsLabel(
          'This is a demo cancellation screen. No order was cancelled and no refund is due.',
        ),
        findsOneWidget,
      );
      await tester.tap(find.text('View demo help'));
      await tester.pumpAndSettle();
      expect(find.byType(HelpScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('Back'));
      await tester.pumpAndSettle();
      expect(find.byType(OrderCancelledScreen), findsOneWidget);
      await tester.tap(find.text('Back to Home'));
      await tester.pumpAndSettle();
      expect(find.byType(HomeScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  for (final english in [true, false]) {
    for (final cancelled in [false, true]) {
      testWidgets('Direct dark order status is a fixture $english $cancelled', (
        tester,
      ) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(
            english: english,
            dark: true,
            preview: true,
            previewBoard: cancelled ? 'order-cancelled' : 'orders-empty',
          ),
        );
        await tester.pumpAndSettle();
        expect(
          cancelled
              ? find.byType(OrderCancelledScreen)
              : find.byType(EmptyOrdersScreen),
          findsOneWidget,
        );
        if (cancelled) {
          expect(
            find.bySemanticsLabel(
              english
                  ? 'This is a demo cancellation screen. No order was cancelled and no refund is due.'
                  : 'هذه شاشة تجريبية. لم يُلغَ أي طلب ولا يوجد مبلغ مسترد.',
            ),
            findsOneWidget,
          );
        }
        await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
        await tester.pumpAndSettle();
        expect(find.byType(OrdersScreen), findsOneWidget);
        expect(find.text('#258741'), findsOneWidget);
        expect(
          find.bySemanticsLabel(english ? 'Cart (2)' : 'السلة (2)'),
          findsOneWidget,
        );
        await tester.tap(find.bySemanticsLabel(english ? 'Home' : 'الرئيسية'));
        await tester.pumpAndSettle();
        expect(find.byType(HomeScreen), findsOneWidget);
        expect(tester.takeException(), isNull);
      });
    }
  }

  for (final english in [false, true]) {
    testWidgets('Dark notifications and source rating flow $english', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        BloomBiteApp(english: english, dark: true, preview: true),
      );
      await tester.pumpAndSettle();
      final notices = english ? 'Notifications' : 'الإشعارات';
      final orders = english ? 'Orders' : 'الطلبات';
      await tester.tap(find.bySemanticsLabel(notices));
      await tester.pumpAndSettle();
      expect(find.byType(NotificationsScreen), findsOneWidget);
      expect(
        find.text(english ? 'Delivery update example' : 'مثال لإشعار التوصيل'),
        findsOneWidget,
      );
      await tester.tap(
        find.text(english ? 'Preview tracking' : 'معاينة التتبع'),
      );
      await tester.pumpAndSettle();
      expect(find.byType(TrackingScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(NotificationsScreen), findsOneWidget);
      final rate = find.bySemanticsLabel(
        english ? 'Preview rating' : 'معاينة التقييم',
      );
      await tester.ensureVisible(rate);
      await tester.tap(rate);
      await tester.pumpAndSettle();
      expect(find.byType(RateOrderScreen), findsOneWidget);
      expect(
        find.text(english ? '4 out of 5 stars' : '٤ من ٥ نجوم'),
        findsOneWidget,
      );
      await tester.tap(find.text(english ? 'Done' : 'تم'));
      await tester.pumpAndSettle();
      expect(find.byType(NotificationsScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(HomeScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel(orders));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel(notices));
      await tester.pumpAndSettle();
      expect(find.byType(NotificationsScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('Light Language applies at once and preserves cart', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const BloomBiteApp(preview: true));
    await tester.pumpAndSettle();
    Future<void> tap(Finder target) async {
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    await tap(find.bySemanticsLabel(RegExp(r'^السلة \(2\)$')));
    await tap(find.bySemanticsLabel(RegExp('زيادة كمية')).first);
    expect(tester.widget<CartScreen>(find.byType(CartScreen)).cart.count, 3);
    await tap(find.bySemanticsLabel('رجوع'));
    await tap(find.bySemanticsLabel('حسابي'));
    await tester.drag(find.byType(ListView).first, const Offset(0, -210));
    await tester.pumpAndSettle();
    await tap(find.text('الإعدادات'));
    expect(find.byType(SettingsScreen), findsOneWidget);
    await tap(find.text('اللغة'));
    expect(find.text('اختر لغة التطبيق'), findsOneWidget);
    // Tapping a Light option applies it at once, like the source boards'
    // direct links between the Arabic and English boards.
    await tap(find.text('English'));
    expect(find.text('Choose app language'), findsOneWidget);
    await tap(find.bySemanticsLabel('Back'));
    expect(find.byType(SettingsScreen), findsOneWidget);
    expect(find.text('Language'), findsOneWidget);
    await tap(find.text('Language'));
    await tap(find.text('Apply'));
    expect(find.bySemanticsLabel(RegExp(r'^Cart \(3\)$')), findsOneWidget);
    await tap(find.bySemanticsLabel(RegExp(r'^Cart \(3\)$')));
    expect(find.text('Medium • Classic crust'), findsOneWidget);
    expect(tester.widget<CartScreen>(find.byType(CartScreen)).cart.count, 3);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Arabic Light Settings opens the local onboarding flow', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const BloomBiteApp(preview: true));
    await tester.pumpAndSettle();
    Future<void> tap(Finder target) async {
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    await tap(find.bySemanticsLabel('حسابي'));
    await tester.drag(find.byType(ListView).first, const Offset(0, -210));
    await tester.pumpAndSettle();
    await tap(find.text('الإعدادات'));
    await tester.drag(find.byType(ListView).first, const Offset(0, -300));
    await tester.pumpAndSettle();
    await tester.tap(find.text('تسجيل الخروج'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    expect(find.byType(WelcomeSplash), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 449));
    expect(find.byType(WelcomeSlide), findsNothing);
    await tester.pump(const Duration(milliseconds: 1));
    await tester.pumpAndSettle();
    expect(find.text('مطاعمك بمكان واحد'), findsOneWidget);
    await tap(find.text('التالي'));
    expect(find.text('وجبتك المفضلة على كيفك'), findsOneWidget);
    await tap(find.text('التالي'));
    expect(find.text('طعم يوصلك وأنت مرتاح'), findsOneWidget);
    await tap(find.text('يلا نبدأ'));
    expect(find.byType(WelcomeLocation), findsOneWidget);
    await tap(find.text('عرض عناوين تجريبية'));
    expect(find.byType(AddressesScreen), findsOneWidget);
    await tap(find.bySemanticsLabel('رجوع'));
    expect(find.byType(WelcomeLocation), findsOneWidget);
    await tap(find.text('متابعة إلى تسجيل الدخول التجريبي'));
    expect(find.byType(DemoAuthScreen), findsOneWidget);
    expect(find.text('يا هلا برجعتك!'), findsOneWidget);
    expect(find.byType(EditableText), findsNothing);
    await tap(find.text('تسجيل الدخول'));
    expect(find.byType(WelcomeHomeLoading), findsOneWidget);
    await tester.tapAt(const Offset(195, 310));
    await tester.pumpAndSettle();
    expect(find.byType(OfflineScreen), findsOneWidget);
    await tap(find.text('إعادة المحاولة'));
    expect(find.byType(HomeScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'Arabic Light Loading waits for a tap, then Offline retries to Home',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        const BloomBiteApp(preview: true, previewBoard: 'home-loading'),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
      expect(find.byType(WelcomeHomeLoading), findsOneWidget);
      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();
      expect(find.byType(WelcomeHomeLoading), findsOneWidget);
      expect(find.byType(OfflineScreen), findsNothing);
      for (final text in ['الرئيسية', 'السلة', 'الطلبات', 'حسابي', '2']) {
        expect(find.text(text), findsOneWidget);
      }
      await tester.tapAt(const Offset(195, 310));
      await tester.pumpAndSettle();
      expect(find.text('لا يوجد اتصال بالإنترنت'), findsOneWidget);
      await tester.tap(find.text('إعادة المحاولة'));
      await tester.pumpAndSettle();
      expect(find.byType(OfflineScreen), findsNothing);
      expect(find.byType(WelcomeHomeLoading), findsNothing);
      expect(find.byType(HomeScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('Arabic Light recovery returns to the same read-only Sign-in', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      const BloomBiteApp(preview: true, previewBoard: 'sign-in'),
    );
    await tester.pumpAndSettle();
    DemoAuthScene scene() =>
        tester.widget<DemoAuthScreen>(find.byType(DemoAuthScreen)).scene;
    final signIn = tester.state(find.byType(DemoAuthScreen));
    Future<void> tap(String text) async {
      await tester.tap(find.text(text).first);
      await tester.pumpAndSettle();
      expect(find.byType(EditableText), findsNothing);
    }

    await tap('نسيت كلمة المرور؟');
    expect(scene(), DemoAuthScene.forgot);
    await tester.tap(find.bySemanticsLabel('رجوع'));
    await tester.pumpAndSettle();
    expect(scene(), DemoAuthScene.signIn);
    await tap('نسيت كلمة المرور؟');
    await tap('إرسال رمز التحقق');
    expect(scene(), DemoAuthScene.otp);
    await tap('تحقّق');
    expect(scene(), DemoAuthScene.newPassword);
    await tap('حفظ كلمة المرور');
    expect(scene(), DemoAuthScene.signIn);
    expect(tester.state(find.byType(DemoAuthScreen)), same(signIn));
    await tap('تسجيل الدخول');
    expect(find.byType(WelcomeHomeLoading), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'Arabic Light direct recovery returns without a stale back stack',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        const BloomBiteApp(preview: true, previewBoard: 'forgot-password'),
      );
      await tester.pumpAndSettle();
      for (final text in ['إرسال رمز التحقق', 'تحقّق', 'حفظ كلمة المرور']) {
        await tester.tap(find.text(text));
        await tester.pumpAndSettle();
        expect(find.byType(EditableText), findsNothing);
      }
      expect(find.text('يا هلا برجعتك!'), findsOneWidget);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.byType(HomeScreen), findsOneWidget);
      expect(find.byType(DemoAuthScreen), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'Arabic Light Register preserves the source Back and terms pose',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        const BloomBiteApp(preview: true, previewBoard: 'sign-in'),
      );
      await tester.pumpAndSettle();
      final signIn = tester.state(find.byType(DemoAuthScreen));
      Future<void> openRegister() async {
        await tester.tap(find.bySemanticsLabel('أنشئ حسابًا'));
        await tester.pumpAndSettle();
        expect(find.text('حساب جديد، أكل أطيب!'), findsOneWidget);
        expect(find.byType(EditableText), findsNothing);
      }

      await openRegister();
      await tester.tap(find.text('عندك حساب؟ سجّل الدخول', findRichText: true));
      await tester.pumpAndSettle();
      expect(find.text('حساب جديد، أكل أطيب!'), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('رجوع'));
      await tester.pumpAndSettle();
      expect(tester.state(find.byType(DemoAuthScreen)), same(signIn));
      await openRegister();
      await tester.tap(find.text('إنشاء حساب'));
      await tester.pumpAndSettle();
      expect(find.byType(WelcomeHomeLoading), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('Arabic Light direct Register has no in-flow Back', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      const BloomBiteApp(preview: true, previewBoard: 'register'),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('رجوع'));
    await tester.pumpAndSettle();
    expect(find.text('حساب جديد، أكل أطيب!'), findsOneWidget);
    expect(find.byType(EditableText), findsNothing);
    await tester.tap(find.text('إنشاء حساب'));
    await tester.pumpAndSettle();
    expect(find.byType(WelcomeHomeLoading), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Search restaurant alias opens only the matching demo', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const BloomBiteApp(preview: true));
    await tester.pumpAndSettle();
    await tester.tap(find.text('ابحث عن مطعم أو وجبة...'));
    await tester.pumpAndSettle();
    final search = tester.state(find.byType(SearchScreen));
    final field = find.byKey(const ValueKey('search-query'));
    await tester.enterText(field, 'رَامِن هاوس');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('عرض سامبورو رامن'));
    await tester.pumpAndSettle();
    expect(find.byType(RestaurantScreen), findsOneWidget);
    expect(find.text('سامبورو رامن'), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('رجوع'));
    await tester.pumpAndSettle();
    expect(tester.state(find.byType(SearchScreen)), same(search));
    expect(tester.widget<TextField>(field).controller?.text, 'رَامِن هاوس');
    await tester.enterText(field, 'بيتزا نابولي');
    await tester.pumpAndSettle();
    expect(
      find.text('ما لقينا نتائج لـ «\u2068بيتزا نابولي\u2069»'),
      findsOneWidget,
    );
    expect(find.bySemanticsLabel('عرض سامبورو رامن'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Arabic Light intro Skip goes to the Location fixture', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    for (final board in [
      'onboarding-restaurants',
      'onboarding-customize',
      'onboarding-delivery',
    ]) {
      await tester.pumpWidget(
        BloomBiteApp(key: ValueKey(board), preview: true, previewBoard: board),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('تخطي'));
      await tester.pumpAndSettle();
      expect(find.byType(WelcomeLocation), findsOneWidget);
      expect(tester.takeException(), isNull);
    }
  });

  testWidgets('Arabic Light Home opens the source address and sample coupons', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const BloomBiteApp(preview: true));
    await tester.pumpAndSettle();
    Future<void> tap(Finder target) async {
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    final address = find.text('البيت · شارع المثال ألف');
    final back = find.bySemanticsLabel('رجوع');
    await tap(address);
    expect(find.byType(AddressesScreen), findsOneWidget);
    expect(find.byType(EditableText), findsNothing);
    await tap(back);
    expect(find.byType(HomeScreen), findsOneWidget);
    await tap(address);
    await tap(find.bySemanticsLabel('رجوع'));
    expect(find.byType(HomeScreen), findsOneWidget);
    expect(address, findsOneWidget);
    await tap(find.bySemanticsLabel('كوبونات تجريبية'));
    expect(find.byType(CouponsScreen), findsOneWidget);
    expect(find.text('BLOOM15'), findsOneWidget);
    expect(find.text('تطبيق'), findsNothing);
    expect(find.byType(CouponsScreen), findsOneWidget);
    await tap(back);
    expect(find.byType(HomeScreen), findsOneWidget);
    expect(find.bySemanticsLabel('السلة (2)'), findsOneWidget);
    await tap(find.bySemanticsLabel('تصفّح الأصناف'));
    expect(find.byType(CategoriesScreen), findsOneWidget);
    await tap(back);
    expect(find.byType(HomeScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'English Light Sample addresses and map have no editing controls',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(280, 653));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(const BloomBiteApp(english: true, preview: true));
      await tester.pumpAndSettle();
      final sampleAddress = find.text('Home · Sample Lane A');
      await tester.tap(sampleAddress);
      await tester.pumpAndSettle();
      expect(find.byType(AddressesScreen), findsOneWidget);
      final back = find.bySemanticsLabel('Back');
      expect(
        tester
            .getRect(find.text('Sample addresses'))
            .overlaps(tester.getRect(back)),
        isFalse,
      );
      expect(
        find.text('Example District, Sample Lane A, Building 1'),
        findsOneWidget,
      );
      expect(find.text('Confirm address'), findsNothing);
      expect(find.byType(AccountFixtureRadio), findsNothing);
      expect(
        find.byWidgetPredicate(
          (w) => w is BloomGlyph && w.name.endsWith('-edit'),
        ),
        findsNothing,
      );
      final map = find.bySemanticsLabel('View sample map');
      await tester.ensureVisible(map);
      await tester.pumpAndSettle();
      await tester.tap(map);
      await tester.pumpAndSettle();
      expect(find.byType(AddressMapPreviewScreen), findsOneWidget);
      expect(find.byType(EditableText), findsNothing);
      expect(find.text('Save address'), findsNothing);
      await tester.tap(back);
      await tester.pumpAndSettle();
      expect(find.byType(AddressesScreen), findsOneWidget);
      await tester.tap(back);
      await tester.pumpAndSettle();
      expect(sampleAddress, findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  for (final (english, dark) in [(false, true), (true, true), (true, false)]) {
    testWidgets('Sample addresses returns to its entry $english / $dark', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        BloomBiteApp(english: english, dark: dark, preview: true),
      );
      await tester.pumpAndSettle();
      Future<void> tap(Finder target) async {
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      final homeAddress = find.text(
        english ? 'Home · Sample Lane A' : 'البيت · شارع المثال ألف',
      );
      final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
      await tap(homeAddress);
      expect(find.byType(AddressesScreen), findsOneWidget);
      expect(find.byType(EditableText), findsNothing);
      await tap(back);
      expect(find.byType(HomeScreen), findsOneWidget);
      expect(homeAddress, findsOneWidget);
      await tap(find.bySemanticsLabel(english ? 'Account' : 'حسابي'));
      final saved = find.text(english ? 'Sample addresses' : 'عناوين تجريبية');
      await tap(saved);
      expect(find.byType(AddressesScreen), findsOneWidget);
      await tap(back);
      expect(find.byType(AccountScreen), findsOneWidget);
      expect(saved, findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets(
    'English Dark Home sample coupons opens the source coupons board',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        const BloomBiteApp(preview: true, english: true, dark: true),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('Sample coupons'));
      await tester.pumpAndSettle();
      expect(find.byType(CouponsScreen), findsOneWidget);
      expect(find.text('BLOOM15'), findsOneWidget);
      expect(find.text('Apply'), findsNothing);
      expect(find.byType(CouponsScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('Back'));
      await tester.pumpAndSettle();
      expect(find.byType(HomeScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('Cart (2)'));
      await tester.pumpAndSettle();
      expect(find.byType(CartScreen), findsOneWidget);
      await tester.tap(find.text('View sample coupons'));
      await tester.pumpAndSettle();
      expect(find.byType(CouponsScreen), findsOneWidget);
      expect(find.byType(TextField), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'English Light Home opens the source address and sample coupons',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(const BloomBiteApp(preview: true, english: true));
      await tester.pumpAndSettle();
      Future<void> tap(Finder target) async {
        await tester.tap(target);
        await tester.pumpAndSettle();
      }

      final address = find.text('Home · Sample Lane A');
      final back = find.bySemanticsLabel('Back');
      await tap(address);
      expect(find.byType(AddressesScreen), findsOneWidget);
      expect(find.byType(EditableText), findsNothing);
      final work = find.text('Work');
      expect(work, findsOneWidget);
      await tap(work);
      expect(find.byType(AddressesScreen), findsOneWidget);
      await tap(back);
      expect(find.byType(HomeScreen), findsOneWidget);
      expect(address, findsOneWidget);
      await tap(find.bySemanticsLabel('Sample coupons'));
      expect(find.byType(CouponsScreen), findsOneWidget);
      expect(find.text('BLOOM15'), findsOneWidget);
      expect(find.text('Apply'), findsNothing);
      expect(find.byType(CouponsScreen), findsOneWidget);
      await tap(back);
      expect(find.byType(HomeScreen), findsOneWidget);
      await tap(find.bySemanticsLabel('Cart (2)'));
      expect(find.byType(CartScreen), findsOneWidget);
      DemoCart cart() =>
          tester.widget<CartScreen>(find.byType(CartScreen)).cart;
      final total = cart().total;
      final count = cart().count;
      await tap(find.text('View sample coupons'));
      expect(find.byType(CouponsScreen), findsOneWidget);
      expect(find.text('Apply'), findsNothing);
      expect(find.byType(CouponsScreen), findsOneWidget);
      await tap(back);
      expect(find.byType(CartScreen), findsOneWidget);
      expect(find.text('Margherita Pizza'), findsOneWidget);
      expect(find.text('Classic Burger'), findsOneWidget);
      for (final amount in [
        '22.00 ₪',
        '25.00 ₪',
        '47.00 ₪',
        '10.00 ₪',
        '5.00- ₪',
      ]) {
        expect(find.text(amount), findsOneWidget);
      }
      expect(cart().total, total);
      expect(cart().count, count);
      expect(tester.takeException(), isNull);
    },
  );

  for (final (english, dark, size) in [
    (false, false, const Size(390, 844)),
    (true, true, const Size(390, 844)),
    (true, false, const Size(1440, 900)),
    (false, true, const Size(1440, 900)),
  ]) {
    testWidgets('Home quick add uses the named dish $english/$dark $size', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(size);
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        BloomBiteApp(preview: true, english: english, dark: dark),
      );
      await tester.pumpAndSettle();
      await tester.drag(find.byType(ListView), const Offset(0, -325));
      await tester.pumpAndSettle();
      final scrollable = find
          .descendant(
            of: find.byType(HomeScreen),
            matching: find.byType(Scrollable),
          )
          .first;
      final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
      for (final (dish, count, total) in [
        (DemoDish.burger, 3, 77),
        (DemoDish.pasta, 4, 109),
        (DemoDish.pasta, 5, 141),
      ]) {
        final button = find.bySemanticsLabel(
          english ? 'Add ${dish.en} to cart' : 'أضف ${dish.ar} إلى السلة',
        );
        await tester.ensureVisible(button);
        await tester.pumpAndSettle();
        final offset = tester
            .state<ScrollableState>(scrollable)
            .position
            .pixels;
        await tester.tap(button);
        await tester.pumpAndSettle();
        final screen = find.byType(CartScreen);
        expect(screen, findsOneWidget);
        final cart = tester.widget<CartScreen>(screen).cart;
        expect(cart.count, count);
        expect(cart.total, total);
        final line = cart.items.singleWhere((line) => line.dish == dish);
        expect(line.quantity, count == 4 ? 1 : 2);
        expect(line.price, dish.price);
        expect(find.text(dish.label(english: english)), findsOneWidget);
        await tester.tap(back);
        await tester.pumpAndSettle();
        expect(
          find.bySemanticsLabel('${english ? 'Cart' : 'السلة'} ($count)'),
          findsOneWidget,
        );
        expect(
          tester.state<ScrollableState>(scrollable).position.pixels,
          offset,
        );
      }
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('Arabic Light address fixtures do not save or change data', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const BloomBiteApp(preview: true));
    await tester.pumpAndSettle();
    Future<void> tap(Finder target) async {
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    await tap(find.bySemanticsLabel('حسابي'));
    await tap(find.text('العناوين'));
    expect(find.byType(AddressesScreen), findsOneWidget);
    expect(find.text('بيت الأهل'), findsOneWidget);
    await tap(find.text('عرض الخريطة التجريبية'));
    expect(find.byType(AddressMapPreviewScreen), findsOneWidget);
    expect(find.byType(EditableText), findsNothing);
    await tap(find.bySemanticsLabel('رجوع'));
    expect(find.byType(AddressesScreen), findsOneWidget);
    expect(find.text('البيت'), findsOneWidget);
    expect(find.text('الافتراضي'), findsNothing);
    await tap(find.bySemanticsLabel('رجوع'));
    expect(find.byType(AccountScreen), findsOneWidget);
    await tap(find.text('عناوين تجريبية'));
    expect(find.byType(AddressesScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Arabic Light Profile uses prototype-only navigation', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(390, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(const BloomBiteApp(preview: true));
    await tester.pumpAndSettle();
    Future<void> tap(Finder target) async {
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    await tap(find.bySemanticsLabel('حسابي'));
    expect(find.byType(AccountScreen), findsOneWidget);
    await tap(find.bySemanticsLabel('تعديل الملف'));
    expect(find.byType(EditProfileScreen), findsOneWidget);
    expect(find.byType(EditableText), findsNothing);
    await tap(find.text('حفظ التغييرات'));
    expect(find.byType(AccountScreen), findsOneWidget);
    await tap(find.bySemanticsLabel('تعديل الملف'));
    await tap(find.bySemanticsLabel('رجوع'));
    expect(find.byType(AccountScreen), findsOneWidget);
    await tap(find.bySemanticsLabel('الإشعارات').first);
    expect(find.byType(NotificationsScreen), findsOneWidget);
    await tap(find.bySemanticsLabel('رجوع'));
    expect(find.byType(AccountScreen), findsOneWidget);
    await tap(find.text('طلباتي'));
    expect(find.byType(OrdersScreen), findsOneWidget);
    await tap(find.bySemanticsLabel('حسابي'));
    expect(find.byType(AccountScreen), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'Arabic Light notifications routes restore their exact source page',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(const BloomBiteApp(preview: true));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('الإشعارات'));
      await tester.pumpAndSettle();
      expect(find.byType(NotificationsScreen), findsOneWidget);
      expect(find.text('اعرض طلبًا تجريبيًا على خريطة ثابتة.'), findsOneWidget);
      await tester.tap(find.text('معاينة التتبع'));
      await tester.pumpAndSettle();
      expect(find.byType(TrackingScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(NotificationsScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('معاينة التقييم'));
      await tester.pumpAndSettle();
      expect(find.byType(RateOrderScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(NotificationsScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(HomeScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('الطلبات'));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('الإشعارات'));
      await tester.pumpAndSettle();
      expect(find.byType(NotificationsScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(OrdersScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'Arabic Light Home, Orders, Details, Tracking and Help use local boards',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        const BloomBiteApp(english: false, dark: false, preview: true),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('الطلبات'));
      await tester.pumpAndSettle();
      expect(find.byType(OrdersScreen), findsOneWidget);
      expect(find.text('#258630'), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('قيد التحضير').first);
      await tester.pumpAndSettle();
      expect(find.text('#258741'), findsOneWidget);
      await tester.tap(find.text('تفاصيل الطلب').first);
      await tester.pumpAndSettle();
      expect(find.byType(OrderDetailsScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('المساعدة'));
      await tester.pumpAndSettle();
      expect(find.byType(HelpScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('رجوع'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('معاينة التتبع'));
      await tester.pumpAndSettle();
      expect(find.byType(TrackingScreen), findsOneWidget);
      expect(find.bySemanticsLabel('خريطة ثابتة للعرض فقط'), findsOneWidget);
      expect(find.text('تفاصيل الطلب'), findsNothing);
      await tester.tap(find.bySemanticsLabel('مساعدة تجريبية'));
      await tester.pumpAndSettle();
      expect(find.byType(HelpScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(TrackingScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(OrderDetailsScreen), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(OrdersScreen), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  for (final (english, dark) in [(true, false), (true, true), (false, true)]) {
    testWidgets(
      'Source orders, navigation and fixture filters $english / $dark',
      (tester) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(english: english, dark: dark, preview: true),
        );
        await tester.pumpAndSettle();
        final ordersName = english ? 'Orders' : 'الطلبات';
        final homeName = english ? 'Home' : 'الرئيسية';
        final accountName = english ? 'Account' : 'حسابي';
        await tester.tap(find.bySemanticsLabel(ordersName));
        await tester.pumpAndSettle();
        expect(find.byType(OrdersScreen), findsOneWidget);
        expect(find.text('#258741'), findsOneWidget);
        await tester.tap(
          find.text(english ? 'Preview tracking' : 'معاينة التتبع').first,
        );
        await tester.pumpAndSettle();
        expect(find.byType(TrackingScreen), findsOneWidget);
        expect(
          find.bySemanticsLabel(
            english
                ? 'Static demo map, no live location'
                : 'خريطة ثابتة للعرض فقط',
          ),
          findsOneWidget,
        );
        final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
        expect(back, findsOneWidget);
        expect(find.bySemanticsLabel('Share'), findsNothing);
        expect(find.bySemanticsLabel('Recenter'), findsNothing);
        expect(find.textContaining('Your driver'), findsNothing);
        expect(find.text('12-18'), findsNothing);
        expect(
          find.text(
            english ? 'Sample delivery steps' : 'مراحل التوصيل في المثال',
          ),
          findsOneWidget,
        );
        expect(
          find.byKey(const ValueKey('tracking-map-canvas')),
          findsOneWidget,
        );
        final detailRow = find.text(english ? 'Order details' : 'تفاصيل الطلب');
        await tester.ensureVisible(detailRow);
        await tester.tap(detailRow);
        await tester.pumpAndSettle();
        expect(find.byType(OrderDetailsScreen), findsOneWidget);
        expect(
          find.text(english ? 'Payment summary' : 'ملخص الدفع'),
          findsOneWidget,
        );
        await tester.tap(
          find.text(english ? 'Preview tracking' : 'معاينة التتبع'),
        );
        await tester.pumpAndSettle();
        expect(find.byType(TrackingScreen), findsOneWidget);
        await tester.ensureVisible(detailRow);
        await tester.tap(detailRow);
        await tester.pumpAndSettle();
        expect(find.byType(OrderDetailsScreen), findsOneWidget);
        if (english) {
          if (!dark) {
            expect(find.text('22.00'), findsOneWidget);
            expect(find.text('52.00'), findsOneWidget);
          }
          for (final control in [
            find.bySemanticsLabel('Help'),
            find.text('Get help with order'),
          ]) {
            await tester.ensureVisible(control);
            await tester.tap(control);
            await tester.pumpAndSettle();
            expect(find.byType(HelpScreen), findsOneWidget);
            await tester.binding.handlePopRoute();
            await tester.pumpAndSettle();
            expect(find.byType(OrderDetailsScreen), findsOneWidget);
          }
        }
        await tester.tap(back);
        await tester.pumpAndSettle();
        expect(find.byType(TrackingScreen), findsOneWidget);
        await tester.tap(back);
        await tester.pumpAndSettle();
        expect(find.byType(OrdersScreen), findsOneWidget);
        if (dark) {
          await tester.tap(
            find.bySemanticsLabel(english ? 'Preparing' : 'قيد التحضير'),
          );
          await tester.pumpAndSettle();
          expect(find.text('#258741'), findsNothing);
          expect(find.text('#258630'), findsOneWidget);
          expect(find.text('#257980'), findsNothing);
        } else {
          expect(find.text('#258630'), findsOneWidget);
          final orderPhotos = find.descendant(
            of: find.byType(OrdersScreen),
            matching: find.byWidgetPredicate(
              (widget) => widget is Image && widget.image is AssetImage,
            ),
          );
          final assetNames = tester
              .widgetList<Image>(orderPhotos)
              .map((image) => (image.image as AssetImage).assetName);
          expect(
            assetNames,
            contains('assets/figma/account/pasta-alfredo.jpg'),
          );
          expect(assetNames, contains('assets/figma/account/french-fries.jpg'));
          expect(
            tester
                .widgetList<BloomGlyph>(find.byType(BloomGlyph))
                .any(
                  (glyph) =>
                      glyph.name == 'orders-en-light-chevron' && glyph.flip,
                ),
            isTrue,
          );
          await tester.drag(find.byType(ListView).first, const Offset(0, -650));
          await tester.pumpAndSettle();
          expect(find.text('Homemade Veggie Pizza'), findsOneWidget);
          expect(find.text('20.00'), findsOneWidget);
          expect(
            tester
                .widgetList<Image>(orderPhotos)
                .map((image) => (image.image as AssetImage).assetName),
            contains('assets/figma/results/vegetable-pizza.jpg'),
          );
          await tester.drag(find.byType(ListView).first, const Offset(0, 650));
          await tester.pumpAndSettle();
          await tester.tap(find.bySemanticsLabel('Preparing'));
          await tester.pumpAndSettle();
          expect(find.text('#258741'), findsOneWidget);
        }
        await tester.tap(find.bySemanticsLabel(accountName));
        await tester.pumpAndSettle();
        expect(find.byType(AccountScreen), findsOneWidget);
        await tester.tap(find.bySemanticsLabel(ordersName));
        await tester.pumpAndSettle();
        expect(find.byType(OrdersScreen), findsOneWidget);
        await tester.tap(find.bySemanticsLabel(accountName));
        await tester.pumpAndSettle();
        expect(find.byType(AccountScreen), findsOneWidget);
        await tester.tap(find.bySemanticsLabel(homeName));
        await tester.pumpAndSettle();
        expect(find.byType(HomeScreen), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  }

  for (final dark in [false, true]) {
    testWidgets('Arabic coupon source and local clipboard $dark', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      String? clipboard;
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') {
          clipboard = (call.arguments as Map)['text'] as String?;
        }
        return null;
      });
      addTearDown(
        () => messenger.setMockMethodCallHandler(SystemChannels.platform, null),
      );
      await tester.pumpWidget(BloomBiteApp(dark: dark, preview: true));
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('السلة (2)'));
      await tester.pumpAndSettle();
      final cart = tester.widget<CartScreen>(find.byType(CartScreen)).cart;
      final before = cart.total;
      final offer = find.text('عرض كوبونات تجريبية');
      await tester.ensureVisible(offer);
      await tester.tap(offer);
      await tester.pumpAndSettle();
      expect(find.text('العروض والكوبونات'), findsOneWidget);
      await tester.tap(find.text('نسخ').first);
      await tester.pumpAndSettle();
      expect(clipboard, 'BLOOM15');
      expect(find.bySemanticsLabel(RegExp('تم نسخ BLOOM15')), findsOneWidget);
      expect(find.text('تم نسخ BLOOM15'), findsOneWidget);
      expect(find.byType(TextField), findsNothing);
      await tester.tap(find.bySemanticsLabel('رجوع'));
      await tester.pumpAndSettle();
      expect(find.byType(CartScreen), findsOneWidget);
      expect(cart.total, before);
      expect(tester.takeException(), isNull);
    });
  }

  test('Demo cart merges identical configurations, adds distinct lines and removes only the chosen items', () {
    final cart = DemoCart();
    addTearDown(cart.dispose);
    expect(cart.total, 52);
    cart.addPizza((
      key: 'pizza:medium:classic:',
      descriptionAr: 'وسط • عجينة تقليدية',
      descriptionEn: 'Medium • Classic crust',
      unitPrice: 22,
      quantity: 2,
    ));
    expect(cart.items.length, 2);
    expect(cart.count, 4);
    expect(cart.total, 96);
    cart.addPizza((
      key: 'pizza:medium:classic:cheese',
      descriptionAr: 'وسط • عجينة تقليدية • جبنة إضافية',
      descriptionEn: 'Medium • Classic crust • Extra cheese',
      unitPrice: 26,
      quantity: 1,
    ));
    expect(cart.items.length, 3);
    expect(cart.total, 122);
    cart.change('burger', -1);
    expect(cart.items.length, 2);
    expect(cart.total, 97);
    cart.change('pizza:medium:classic:cheese', -1);
    cart.change('pizza:medium:classic:', -3);
    expect(cart.items, isEmpty);
    expect(cart.total, 0);
  });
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
          find.text(english ? 'Featured pizza' : 'بيتزا مميزة'),
          findsOneWidget,
        );
        expect(find.text(english ? 'Categories' : 'الأصناف'), findsNWidgets(2));
        expect(
          find.text(english ? 'Most ordered' : 'الأكثر طلبًا'),
          findsOneWidget,
        );
        final bar = find.text(english ? 'Cart' : 'السلة');
        final barPosition = tester.getCenter(bar);
        final scroll = find.byType(ListView).first;
        await tester.scrollUntilVisible(
          find.text(english ? 'Restaurant previews' : 'معاينة المطاعم'),
          300,
          scrollable: find
              .descendant(of: scroll, matching: find.byType(Scrollable))
              .first,
        );
        expect(
          find.text(english ? 'Restaurant previews' : 'معاينة المطاعم'),
          findsOneWidget,
        );
        expect(tester.getCenter(bar), barPosition);
        expect(tester.takeException(), isNull);
      });
      for (final size in [
        const Size(280, 653),
        const Size(390, 844),
        const Size(1440, 900),
      ]) {
        testWidgets('Demo Search match and recovery $english/$dark $size', (
          tester,
        ) async {
          await tester.binding.setSurfaceSize(size);
          addTearDown(() => tester.binding.setSurfaceSize(null));
          await tester.pumpWidget(
            BloomBiteApp(english: english, dark: dark, preview: true),
          );
          await tester.pumpAndSettle();
          Future<void> tap(Finder finder) async {
            await tester.tap(finder);
            await tester.pumpAndSettle();
          }

          await tap(
            find.text(
              english
                  ? 'Search for a restaurant or dish...'
                  : 'ابحث عن مطعم أو وجبة...',
            ),
          );
          expect(find.byType(SearchScreen), findsOneWidget);
          expect(
            find.bySemanticsLabel(english ? 'Voice search' : 'البحث الصوتي'),
            findsNothing,
          );
          final field = find.byKey(const ValueKey('search-query'));
          Future<void> enter(String query) async {
            await tester.enterText(field, query);
            await tester.pumpAndSettle();
          }

          final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
          await enter('  ');
          expect(
            find.text(english ? 'Explore the menu' : 'جرّب من القائمة'),
            findsOneWidget,
          );
          final pizza = english ? 'PIZZA    MARGH' : 'بِيتزا مارغ';
          await enter(pizza);
          expect(
            find.text(english ? 'Search results' : 'نتائج البحث'),
            findsOneWidget,
          );
          expect(
            find.text(english ? 'Margherita Pizza' : 'بيتزا مارغريتا'),
            findsOneWidget,
          );
          expect(
            find.text(english ? 'Classic Burger' : 'برجر كلاسيك'),
            findsNothing,
          );
          await tester.testTextInput.receiveAction(TextInputAction.search);
          await tester.pumpAndSettle();
          await tap(
            find.bySemanticsLabel(
              english
                  ? 'Customize Margherita Pizza'
                  : 'اختيار إضافات بيتزا مارغريتا',
            ),
          );
          expect(find.byType(ProductScreen), findsOneWidget);
          await tap(back);
          expect(tester.widget<TextField>(field).controller?.text, pizza);
          await enter(english ? 'BoLoG' : 'بُولون');
          await tap(
            find.bySemanticsLabel(
              english
                  ? 'Add Pasta Bolognese to cart'
                  : 'أضف باستا بولونيز إلى السلة',
            ),
          );
          final cart = tester.widget<CartScreen>(find.byType(CartScreen)).cart;
          expect(
            cart.items
                .singleWhere((item) => item.dish == DemoDish.pasta)
                .quantity,
            1,
          );
          expect(cart.total, 84);
          await tap(back);
          final unknown = english ? 'vegan sushi' : 'سوشي نباتي';
          await enter(unknown);
          expect(
            find.text(
              english
                  ? 'No results for “\u2068$unknown\u2069”'
                  : 'ما لقينا نتائج لـ «\u2068$unknown\u2069»',
            ),
            findsOneWidget,
          );
          expect(find.byType(SearchScreen), findsOneWidget);
          await tap(
            find.text(english ? 'Browse all categories' : 'تصفّح كل الأصناف'),
          );
          expect(find.byType(CategoriesScreen), findsOneWidget);
          await tap(back);
          expect(tester.widget<TextField>(field).controller?.text, unknown);
          await tap(find.byTooltip(english ? 'Clear search' : 'مسح البحث'));
          expect(tester.widget<TextField>(field).controller?.text, isEmpty);
          expect(
            find.text(english ? 'Recent searches' : 'عمليات البحث الأخيرة'),
            findsOneWidget,
          );
          await tap(find.text(english ? 'Clear all' : 'مسح الكل'));
          expect(
            find.text(english ? 'Recent searches' : 'عمليات البحث الأخيرة'),
            findsNothing,
          );
          expect(tester.takeException(), isNull);
        });
      }
      for (final width in [280.0, 1440.0]) {
        testWidgets(
          'Home header Categories button opens the full catalog $english/$dark $width',
          (tester) async {
            await tester.binding.setSurfaceSize(Size(width, 820));
            addTearDown(() => tester.binding.setSurfaceSize(null));
            await tester.pumpWidget(
              BloomBiteApp(english: english, dark: dark, preview: true),
            );
            await tester.pumpAndSettle();
            expect(
              find.bySemanticsLabel(english ? 'Filters' : 'الفلترة والترتيب'),
              findsNothing,
            );
            final entry = find.bySemanticsLabel(
              english ? 'Browse categories' : 'تصفّح الأصناف',
            );
            await tester.tap(entry);
            await tester.pumpAndSettle();
            expect(find.byType(CategoriesScreen), findsOneWidget);
            expect(find.byType(PizzaFilters), findsNothing);
            await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
            await tester.pumpAndSettle();
            expect(entry, findsOneWidget);
            expect(tester.takeException(), isNull);
          },
        );
      }
      testWidgets(
        'Pizza results apply filters and use the matching product $english/$dark',
        (tester) async {
          await tester.binding.setSurfaceSize(const Size(390, 844));
          addTearDown(() => tester.binding.setSurfaceSize(null));
          await tester.pumpWidget(
            BloomBiteApp(english: english, dark: dark, preview: true),
          );
          await tester.pumpAndSettle();
          Future<void> tap(Finder finder) async {
            await tester.ensureVisible(finder);
            await tester.pumpAndSettle();
            await tester.tap(finder);
            await tester.pumpAndSettle();
          }

          await tap(
            find.bySemanticsLabel(english ? 'Browse pizza' : 'تصفّح البيتزا'),
          );
          expect(find.byType(PizzaScreen), findsOneWidget);
          final filter = find.bySemanticsLabel(
            english ? 'Sort and filter' : 'الفلترة والترتيب',
          );
          final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
          final pepperoni = find.text(
            english ? 'Pepperoni Pizza' : 'بيتزا بيبروني',
          );
          final margherita = find.text(
            english ? 'Margherita Pizza' : 'بيتزا مارغريتا',
          );
          expect(
            find.text(english ? 'Results: 3' : 'النتائج: 3'),
            findsOneWidget,
          );
          await tap(pepperoni);
          expect(find.byType(ProductScreen), findsNothing);
          await tap(filter);
          expect(find.byType(PizzaFilters), findsOneWidget);
          await tap(find.text(english ? 'Top rated' : 'الأعلى تقييمًا'));
          await tap(find.text(english ? 'Under 25' : 'أقل من 25'));
          await tap(
            find.text(english ? 'Show results (2)' : 'عرض النتائج (2)'),
          );
          expect(find.byType(PizzaFilters), findsNothing);
          expect(pepperoni, findsNothing);
          expect(
            find.text(english ? 'Results: 2' : 'النتائج: 2'),
            findsOneWidget,
          );
          final veggie = find.text(
            english ? 'Homemade Veggie Pizza' : 'بيتزا خضار منزلية',
          );
          expect(
            tester.getTopLeft(veggie).dy,
            lessThan(tester.getTopLeft(margherita).dy),
          );
          await tap(margherita);
          expect(find.byType(ProductScreen), findsOneWidget);
          await tap(back);
          await tap(filter);
          await tap(find.text(english ? 'Over 40' : 'أكثر من 40'));
          await tap(
            find.text(english ? 'Show results (0)' : 'عرض النتائج (0)'),
          );
          expect(
            find.text(english ? 'Results: 0' : 'النتائج: 0'),
            findsOneWidget,
          );
          await tap(
            find.text(
              english ? 'Reset search and filters' : 'إعادة ضبط البحث والفلاتر',
            ),
          );
          expect(pepperoni, findsOneWidget);
          await tester.enterText(
            find.byType(TextField).first,
            english ? 'Margh' : 'مارغ',
          );
          await tester.pumpAndSettle();
          expect(
            find.text(english ? 'Results: 1' : 'النتائج: 1'),
            findsOneWidget,
          );
          expect(margherita, findsOneWidget);
          expect(pepperoni, findsNothing);
          expect(tester.takeException(), isNull);
        },
      );
      testWidgets('Categories links only to matching demos $english/$dark', (
        tester,
      ) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(
            english: english,
            dark: dark,
            preview: true,
            previewBoard: 'categories',
          ),
        );
        await tester.pumpAndSettle();
        Future<void> tap(Finder finder) async {
          await tester.ensureVisible(finder);
          await tester.pumpAndSettle();
          await tester.tap(finder);
          await tester.pumpAndSettle();
        }

        final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
        await tap(find.text(english ? 'View burgers' : 'عرض البرغر'));
        expect(find.byType(SearchScreen), findsOneWidget);
        expect(
          find.text(english ? 'Classic Burger' : 'برجر كلاسيك'),
          findsOneWidget,
        );
        expect(
          find.text(english ? 'Margherita Pizza' : 'بيتزا مارغريتا'),
          findsNothing,
        );
        await tap(back);
        await tap(find.text(english ? 'Pizza' : 'البيتزا'));
        expect(find.byType(PizzaScreen), findsOneWidget);
        await tap(back);
        final scrolling = find
            .descendant(
              of: find.byType(CategoriesScreen),
              matching: find.byType(Scrollable),
            )
            .first;
        tester.state<ScrollableState>(scrolling).position.jumpTo(0);
        await tester.pumpAndSettle();
        await tap(find.text(english ? 'Samboro Ramen' : 'سامبورو رامن'));
        expect(find.byType(RestaurantScreen), findsOneWidget);
        await tap(back);
        final pasta = find.text(english ? 'Pasta & Noodles' : 'مكرونة ونودلز');
        await tester.scrollUntilVisible(pasta, 220, scrollable: scrolling);
        await tap(pasta);
        expect(find.byType(SearchScreen), findsOneWidget);
        expect(
          find.text(english ? 'Pasta Bolognese' : 'باستا بولونيز'),
          findsOneWidget,
        );
        await tap(back);
        final dessert = find.text(english ? 'Desserts' : 'حلويات');
        await tester.scrollUntilVisible(dessert, 160, scrollable: scrolling);
        await tap(dessert);
        expect(find.byType(CategoriesScreen), findsOneWidget);
        expect(tester.takeException(), isNull);
      });
      for (final width in [280.0, 1440.0]) {
        testWidgets('Home featured pizza and coupons $english/$dark $width', (
          tester,
        ) async {
          await tester.binding.setSurfaceSize(Size(width, 720));
          addTearDown(() => tester.binding.setSurfaceSize(null));
          await tester.pumpWidget(
            BloomBiteApp(english: english, dark: dark, preview: true),
          );
          await tester.pumpAndSettle();
          final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
          final browse = find.bySemanticsLabel(
            english ? 'Browse pizza' : 'تصفّح البيتزا',
          );
          final coupons = find.bySemanticsLabel(
            english ? 'Sample coupons' : 'كوبونات تجريبية',
          );
          final cart = find.bySemanticsLabel(
            english ? 'Cart (2)' : 'السلة (2)',
          );
          Future<void> tap(Finder target) async {
            await tester.tap(target);
            await tester.pumpAndSettle();
          }

          expect(find.text(english ? '30% OFF' : 'خصم 30%'), findsNothing);
          expect(find.text(english ? 'Ends in' : 'ينتهي خلال'), findsNothing);
          expect(cart, findsOneWidget);
          await tap(browse);
          expect(find.byType(PizzaScreen), findsOneWidget);
          expect(find.byType(CouponsScreen), findsNothing);
          await tap(back);
          expect(cart, findsOneWidget);
          await tap(coupons);
          expect(find.byType(CouponsScreen), findsOneWidget);
          expect(find.text('BLOOM15'), findsOneWidget);
          await tap(back);
          expect(cart, findsOneWidget);
          expect(tester.takeException(), isNull);
        });
      }
      for (final width in [390.0, 1440.0]) {
        testWidgets(
          'Home demo menu card opens categories $english/$dark $width',
          (tester) async {
            await tester.binding.setSurfaceSize(Size(width, 900));
            addTearDown(() => tester.binding.setSurfaceSize(null));
            await tester.pumpWidget(
              BloomBiteApp(english: english, dark: dark, preview: true),
            );
            await tester.pumpAndSettle();
            final home = find.byType(HomeScreen);
            final scroll = find
                .descendant(of: home, matching: find.byType(Scrollable))
                .first;
            final browse = find.text(
              english ? 'Browse the demo menu' : 'تصفّح القائمة التجريبية',
            );
            await tester.scrollUntilVisible(browse, 180, scrollable: scroll);
            await tester.ensureVisible(browse);
            await tester.pumpAndSettle();
            final before = tester.getTopLeft(browse);
            await tester.tap(browse);
            await tester.pumpAndSettle();
            expect(find.byType(CategoriesScreen), findsOneWidget);
            expect(find.byType(PizzaScreen), findsNothing);
            expect(find.byType(CartScreen), findsNothing);
            await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
            await tester.pumpAndSettle();
            expect(home, findsOneWidget);
            expect(tester.getTopLeft(browse), before);
            expect(tester.takeException(), isNull);
          },
        );
      }
      for (final width in [280.0, 1440.0]) {
        testWidgets(
          'Home category shortcuts and no fake heart $english/$dark $width',
          (tester) async {
            await tester.binding.setSurfaceSize(Size(width, 820));
            addTearDown(() => tester.binding.setSurfaceSize(null));
            await tester.pumpWidget(
              BloomBiteApp(english: english, dark: dark, preview: true),
            );
            await tester.pumpAndSettle();
            final home = find.byType(HomeScreen);
            final scroll = find
                .descendant(of: home, matching: find.byType(Scrollable))
                .first;
            final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
            Future<void> tap(Finder target) async {
              await tester.ensureVisible(target);
              await tester.pumpAndSettle();
              await tester.tap(target);
              await tester.pumpAndSettle();
            }

            final pizza = find.bySemanticsLabel(english ? 'Pizza' : 'بيتزا');
            final burger = find.bySemanticsLabel(english ? 'Burgers' : 'برجر');
            final pasta = find.bySemanticsLabel(english ? 'Pasta' : 'باستا');
            await tester.scrollUntilVisible(pizza, 180, scrollable: scroll);
            for (final label
                in english
                    ? ['Fish', 'Chicken', 'Shawarma']
                    : ['سمك', 'دجاج', 'شاورما']) {
              expect(find.text(label), findsNothing);
            }
            await tap(pizza);
            expect(find.byType(PizzaScreen), findsOneWidget);
            await tap(back);
            await tap(burger);
            expect(find.byType(SearchScreen), findsOneWidget);
            expect(
              find.text(english ? 'Classic Burger' : 'برجر كلاسيك'),
              findsOneWidget,
            );
            expect(
              find.text(english ? 'Pasta Bolognese' : 'باستا بولونيز'),
              findsNothing,
            );
            await tap(back);
            await tap(pasta);
            expect(find.byType(SearchScreen), findsOneWidget);
            expect(
              find.text(english ? 'Pasta Bolognese' : 'باستا بولونيز'),
              findsOneWidget,
            );
            expect(
              find.text(english ? 'Classic Burger' : 'برجر كلاسيك'),
              findsNothing,
            );
            await tap(back);
            final dishes = find.byType(HomeDishes);
            await tester.scrollUntilVisible(dishes, 130, scrollable: scroll);
            expect(
              find.descendant(
                of: dishes,
                matching: find.byWidgetPredicate(
                  (w) => w is BloomGlyph && w.name == 'heart',
                ),
              ),
              findsNothing,
            );
            expect(tester.takeException(), isNull);
          },
        );
      }
      testWidgets('Home restaurant route opens only Samboro $english/$dark', (
        tester,
      ) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(english: english, dark: dark, preview: true),
        );
        await tester.pumpAndSettle();
        final home = find.byType(HomeScreen);
        final scroll = find
            .descendant(of: home, matching: find.byType(Scrollable))
            .first;
        final kitchen = find.text(
          english ? "Um Mohammad's Kitchen" : 'مطبخ أم محمد',
        );
        await tester.scrollUntilVisible(kitchen, 220, scrollable: scroll);
        await tester.ensureVisible(kitchen);
        await tester.pumpAndSettle();
        await tester.tap(kitchen);
        await tester.pumpAndSettle();
        expect(home, findsOneWidget);
        expect(find.byType(RestaurantScreen), findsNothing);
        final unsupported = find.text(english ? 'Crispy Wings' : 'كرسبي وينغز');
        await tester.scrollUntilVisible(unsupported, 250, scrollable: scroll);
        await tester.ensureVisible(unsupported);
        await tester.pumpAndSettle();
        await tester.tap(unsupported);
        await tester.pumpAndSettle();
        expect(home, findsOneWidget);
        expect(find.byType(RestaurantScreen), findsNothing);
        final supported = find.text(english ? 'Samboro Ramen' : 'سامبورو رامن');
        await tester.ensureVisible(supported);
        await tester.pumpAndSettle();
        await tester.tap(supported);
        await tester.pumpAndSettle();
        expect(find.byType(RestaurantScreen), findsOneWidget);
        expect(supported, findsOneWidget);
        expect(tester.takeException(), isNull);
      });
      testWidgets(
        'Restaurant preview and matching pizza options $english / $dark',
        (tester) async {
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
          final ramen = find.text(english ? 'Samboro Ramen' : 'سامبورو رامن');
          await tester.scrollUntilVisible(ramen, 220, scrollable: homeScroll);
          await tester.pumpAndSettle();
          final homePosition = tester
              .state<ScrollableState>(homeScroll)
              .position;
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
          final previewMenu = find.text(
            english
                ? 'Menu preview only. Ordering from this restaurant isn’t available in the demo.'
                : 'معاينة القائمة فقط. الطلب من هذا المطعم غير متاح في النسخة التجريبية.',
          );
          expect(previewMenu, findsOneWidget);
          final dish = find.text(english ? 'Chicken Ramen' : 'رامن الدجاج');
          await tester.ensureVisible(dish);
          await tester.pumpAndSettle();
          await tester.tap(dish);
          await tester.pumpAndSettle();
          expect(find.byType(ProductScreen), findsNothing);
          expect(find.text(english ? 'Free' : 'مجاني'), findsNothing);
          final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
          await tester.tap(back);
          await tester.pumpAndSettle();
          await tester.tap(
            find.text(
              english
                  ? 'Search for a restaurant or dish...'
                  : 'ابحث عن مطعم أو وجبة...',
            ),
          );
          await tester.pumpAndSettle();
          await tester.tap(
            find.bySemanticsLabel(
              english
                  ? 'Customize Margherita Pizza'
                  : 'اختيار إضافات بيتزا مارغريتا',
            ),
          );
          await tester.pumpAndSettle();
          expect(find.byType(ProductScreen), findsOneWidget);
          expect(
            find.text(english ? 'Margherita Pizza' : 'بيتزا مارغريتا'),
            findsOneWidget,
          );
          await tester.tap(
            find.bySemanticsLabel(
              english ? 'Increase quantity' : 'زيادة الكمية',
            ),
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
          await tester.scrollUntilVisible(
            extras,
            250,
            scrollable: productScroll,
          );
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
            find.bySemanticsLabel(
              english ? 'Decrease quantity' : 'تقليل الكمية',
            ),
          );
          await tester.pumpAndSettle();
          expect(find.text(english ? '26.00 ₪' : '₪ 26.00'), findsOneWidget);
          Navigator.of(tester.element(find.byType(ProductScreen))).pop();
          await tester.pumpAndSettle();
          expect(find.byType(SearchScreen), findsOneWidget);
          expect(tester.takeException(), isNull);
        },
      );
      for (final size in [const Size(390, 844), const Size(1440, 900)]) {
        testWidgets(
          'Restaurant cart dock follows session $english/$dark $size',
          (tester) async {
            await tester.binding.setSurfaceSize(size);
            addTearDown(() => tester.binding.setSurfaceSize(null));
            await tester.pumpWidget(
              BloomBiteApp(
                english: english,
                dark: dark,
                preview: true,
                previewBoard: 'restaurant',
              ),
            );
            await tester.pumpAndSettle();
            final dock = find.byKey(const ValueKey('restaurant-cart-dock'));
            final viewCart = find.text(english ? 'View cart' : 'عرض السلة');
            final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
            Finder inDock(String label) =>
                find.descendant(of: dock, matching: find.text(label));
            Future<void> tap(Finder target) async {
              await tester.ensureVisible(target);
              await tester.pumpAndSettle();
              await tester.tap(target);
              await tester.pumpAndSettle();
            }

            expect(
              inDock(english ? 'Quantity: 2' : 'الكمية: 2'),
              findsOneWidget,
            );
            expect(
              inDock(english && dark ? '52.00 ₪' : '₪ 52.00'),
              findsOneWidget,
            );
            await tap(viewCart);
            await tap(
              find.bySemanticsLabel(
                english
                    ? 'Increase quantity of Classic Burger'
                    : 'زيادة كمية برجر كلاسيك',
              ),
            );
            await tap(back);
            expect(
              inDock(english ? 'Quantity: 3' : 'الكمية: 3'),
              findsOneWidget,
            );
            expect(
              inDock(english && dark ? '77.00 ₪' : '₪ 77.00'),
              findsOneWidget,
            );
            expect(
              find.textContaining(english ? 'Free delivery' : 'توصيل مجاني'),
              findsNothing,
            );
            await tap(viewCart);
            for (final n in [
              english
                  ? 'Decrease quantity of Classic Burger'
                  : 'تقليل كمية برجر كلاسيك',
              english
                  ? 'Decrease quantity of Classic Burger'
                  : 'تقليل كمية برجر كلاسيك',
              english
                  ? 'Decrease quantity of Margherita Pizza'
                  : 'تقليل كمية بيتزا مارغريتا',
            ]) {
              await tap(find.bySemanticsLabel(n));
            }
            expect(
              find.text(english ? 'Your cart is empty' : 'سلتك فاضية'),
              findsOneWidget,
            );
            await tap(back);
            expect(
              inDock(english ? 'Cart is empty' : 'السلة فارغة'),
              findsOneWidget,
            );
            expect(
              find.descendant(of: dock, matching: find.byType(CartAmount)),
              findsNothing,
            );
            expect(tester.takeException(), isNull);
          },
        );
      }
      testWidgets(
        'Restaurant About and Reviews preserve menu navigation $english / $dark',
        (tester) async {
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
          final ramen = find.text(english ? 'Samboro Ramen' : 'سامبورو رامن');
          await tester.scrollUntilVisible(ramen, 220, scrollable: homeScroll);
          await tester.pumpAndSettle();
          final position = tester.state<ScrollableState>(homeScroll).position;
          position.jumpTo(position.pixels + tester.getCenter(ramen).dy - 460);
          await tester.pumpAndSettle();
          await tester.tap(ramen);
          await tester.pumpAndSettle();
          expect(find.byType(RestaurantScreen), findsOneWidget);
          await tester.tap(find.text(english ? 'About' : 'عن المطعم'));
          await tester.pumpAndSettle();
          expect(find.byType(RestaurantInfoScreen), findsOneWidget);
          expect(
            find.text(english ? 'Opening hours' : 'ساعات العمل'),
            findsOneWidget,
          );
          expect(
            find.text(english ? 'Open in Maps' : 'افتح بالخرائط'),
            findsNothing,
          );
          expect(
            find.text(english ? 'Call restaurant' : 'اتصل بالمطعم'),
            findsNothing,
          );
          // The tabs switch sections in place in every variant.
          await tester.tap(find.text(english ? 'Reviews' : 'التقييمات'));
          await tester.pumpAndSettle();
          expect(find.byType(RestaurantInfoScreen), findsOneWidget);
          expect(
            find.text(english ? 'Customer photos' : 'صور الزبائن'),
            findsOneWidget,
          );
          // The review filters work on the local sample reviews.
          await tester.tap(find.text(english ? '4 stars' : '4 نجوم'));
          await tester.pumpAndSettle();
          expect(find.text(english ? 'Sara A.' : 'سارة ع.'), findsOneWidget);
          expect(find.text(english ? 'Ahmad M.' : 'أحمد م.'), findsNothing);
          await tester.tap(find.text(english ? 'All' : 'الكل'));
          await tester.pumpAndSettle();
          expect(find.text(english ? 'Ahmad M.' : 'أحمد م.'), findsOneWidget);
          // The sort control toggles between newest and oldest first.
          await tester.tap(
            find.text(english ? 'Newest first' : 'الأحدث أولاً'),
          );
          await tester.pumpAndSettle();
          expect(
            find.text(english ? 'Oldest first' : 'الأقدم أولاً'),
            findsOneWidget,
          );
          // Back returns to the restaurant menu from the reviews section.
          await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
          await tester.pumpAndSettle();
          expect(find.byType(RestaurantScreen), findsOneWidget);
          expect(find.byType(RestaurantInfoScreen), findsNothing);
          // The Menu tab on the info screen also returns to the menu.
          await tester.tap(find.text(english ? 'About' : 'عن المطعم'));
          await tester.pumpAndSettle();
          expect(
            find.text(english ? 'Opening hours' : 'ساعات العمل'),
            findsOneWidget,
          );
          await tester.tap(find.text(english ? 'Menu' : 'قائمة الطعام'));
          await tester.pumpAndSettle();
          expect(find.byType(RestaurantScreen), findsOneWidget);
          expect(find.byType(RestaurantInfoScreen), findsNothing);
          // The sample-reviews stat still opens the reviews section.
          await tester.tap(
            find.text(english ? 'Sample reviews' : 'تقييمات تجريبية'),
          );
          await tester.pumpAndSettle();
          expect(
            find.text(english ? 'Customer photos' : 'صور الزبائن'),
            findsOneWidget,
          );
          await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
          await tester.pumpAndSettle();
          expect(find.byType(RestaurantScreen), findsOneWidget);
          expect(tester.takeException(), isNull);
        },
      );

      if (dark || english) {
        testWidgets(
          'Account source profile and coupon navigation $english / $dark',
          (tester) async {
            await tester.binding.setSurfaceSize(const Size(390, 844));
            addTearDown(() => tester.binding.setSurfaceSize(null));
            await tester.pumpWidget(
              BloomBiteApp(english: english, dark: dark, preview: true),
            );
            await tester.pumpAndSettle();
            await tester.tap(
              find.bySemanticsLabel(english ? 'Account' : 'حسابي'),
            );
            await tester.pumpAndSettle();
            expect(find.byType(AccountScreen), findsOneWidget);
            expect(
              find.text(english ? 'Zeinab Almudalal' : 'زينب المدلل'),
              findsOneWidget,
            );
            await tester.tap(
              find.bySemanticsLabel(english ? 'Edit profile' : 'تعديل الملف'),
            );
            await tester.pumpAndSettle();
            expect(find.byType(EditProfileScreen), findsOneWidget);
            expect(find.byType(TextField), findsNothing);
            await tester.tap(
              find.text(english ? 'Save changes' : 'حفظ التغييرات'),
            );
            await tester.pumpAndSettle();
            expect(find.byType(EditProfileScreen), findsNothing);
            expect(find.byType(AccountScreen), findsOneWidget);
            final coupons = find.text(
              english ? 'Offers & coupons' : 'العروض والكوبونات',
            );
            await tester.ensureVisible(coupons);
            await tester.tap(coupons);
            await tester.pumpAndSettle();
            expect(find.byType(CouponsScreen), findsOneWidget);
            await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
            await tester.pumpAndSettle();
            await tester.tap(
              find.bySemanticsLabel(english ? 'Cart (2)' : 'السلة (2)'),
            );
            await tester.pumpAndSettle();
            expect(find.byType(CartScreen), findsOneWidget);
            await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
            await tester.pumpAndSettle();
            expect(find.byType(AccountScreen), findsOneWidget);
            await tester.tap(
              find.bySemanticsLabel(english ? 'Home' : 'الرئيسية'),
            );
            await tester.pumpAndSettle();
            expect(find.byType(HomeScreen), findsOneWidget);
            expect(tester.takeException(), isNull);
          },
        );
      }
      if (dark || english) {
        testWidgets(
          'Account fixtures for saved addresses and language $english / $dark',
          (tester) async {
            await tester.binding.setSurfaceSize(const Size(390, 844));
            addTearDown(() => tester.binding.setSurfaceSize(null));
            await tester.pumpWidget(
              BloomBiteApp(english: english, dark: dark, preview: true),
            );
            await tester.pumpAndSettle();
            final account = find.bySemanticsLabel(
              english ? 'Account' : 'حسابي',
            );
            await tester.tap(account);
            await tester.pumpAndSettle();
            await tester.tap(
              find.text(english ? 'Sample addresses' : 'عناوين تجريبية'),
            );
            await tester.pumpAndSettle();
            expect(find.byType(AddressesScreen), findsOneWidget);
            final add = find.text(
              english ? 'View sample map' : 'عرض الخريطة التجريبية',
            );
            await tester.tap(add);
            await tester.pumpAndSettle();
            expect(find.byType(AddressMapPreviewScreen), findsOneWidget);
            expect(find.byType(TextField), findsNothing);
            expect(
              find.text(english ? 'Save address' : 'حفظ العنوان'),
              findsNothing,
            );
            final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
            await tester.tap(back);
            await tester.pumpAndSettle();
            expect(find.byType(AddressMapPreviewScreen), findsNothing);
            expect(find.byType(AddressesScreen), findsOneWidget);
            if (!dark) expect(find.text('Work'), findsOneWidget);
            await tester.tap(back);
            await tester.pumpAndSettle();
            final settings = find.text(english ? 'Settings' : 'الإعدادات');
            await tester.drag(
              find.byType(ListView).first,
              const Offset(0, -180),
            );
            await tester.pumpAndSettle();
            await tester.tap(settings);
            await tester.pumpAndSettle();
            expect(find.byType(SettingsScreen), findsOneWidget);
            await tester.tap(find.text(english ? 'Language' : 'اللغة'));
            await tester.pumpAndSettle();
            expect(find.byType(LanguageScreen), findsOneWidget);
            final radios = tester
                .widgetList<AccountFixtureRadio>(
                  find.byType(AccountFixtureRadio),
                )
                .toList();
            expect(radios, hasLength(2));
            // Every source board, Light and Dark, selects the Arabic radio,
            // while the outline marks the board's displayed language.
            expect(radios.map((radio) => radio.selected), [true, false]);
            if (dark) {
              if (!english) {
                final subtitle = tester.widget<Text>(
                  find.text('Arabic · من اليمين لليسار'),
                );
                expect(subtitle.textDirection, TextDirection.ltr);
              }
              await tester.tap(find.text(english ? 'العربية' : 'English'));
              await tester.pumpAndSettle();
              expect(find.byType(LanguageScreen), findsOneWidget);
              expect(find.text(english ? 'Apply' : 'تطبيق'), findsOneWidget);
              await tester.tap(find.text(english ? 'Apply' : 'تطبيق'));
              await tester.pumpAndSettle();
              expect(find.byType(SettingsScreen), findsOneWidget);
            } else {
              // Light options apply the tapped language at once, matching
              // the source boards' direct links.
              await tester.tap(find.text(english ? 'العربية' : 'English'));
              await tester.pumpAndSettle();
              expect(find.byType(LanguageScreen), findsOneWidget);
              expect(
                find.text(english ? 'اختر لغة التطبيق' : 'Choose app language'),
                findsOneWidget,
              );
              await tester.tap(find.text(english ? 'تطبيق' : 'Apply'));
              await tester.pumpAndSettle();
              expect(find.byType(HomeScreen), findsOneWidget);
            }
            expect(tester.takeException(), isNull);
          },
        );
      }
      for (final size in [
        const Size(280, 653),
        const Size(390, 844),
        const Size(1440, 900),
      ]) {
        testWidgets('Add from order preserves cart $english/$dark $size', (
          tester,
        ) async {
          await tester.binding.setSurfaceSize(size);
          addTearDown(() => tester.binding.setSurfaceSize(null));
          await tester.pumpWidget(
            BloomBiteApp(english: english, dark: dark, preview: true),
          );
          await tester.pumpAndSettle();
          Future<void> tap(Finder finder) async {
            await tester.ensureVisible(finder);
            await tester.pumpAndSettle();
            await tester.tap(finder);
            await tester.pumpAndSettle();
          }

          final homeCart = english ? 'Cart' : 'السلة';
          final back = find.bySemanticsLabel(english ? 'Back' : 'رجوع');
          await tap(find.bySemanticsLabel('$homeCart (2)'));
          final cart = tester.widget<CartScreen>(find.byType(CartScreen)).cart;
          await tap(
            find.bySemanticsLabel(
              english
                  ? 'Increase quantity of Classic Burger'
                  : 'زيادة كمية برجر كلاسيك',
            ),
          );
          await tap(back);
          await tap(find.bySemanticsLabel(english ? 'Orders' : 'الطلبات'));
          await tap(find.text(english ? 'Order details' : 'تفاصيل الطلب'));
          final preview = find.text(
            english ? 'Add from this order' : 'إضافة للسلة',
          );
          await tap(preview);
          expect(cart.count, 3);
          expect(
            find.text(english ? '1 × Margherita Pizza' : '١ × بيتزا مارغريتا'),
            findsOneWidget,
          );
          expect(
            find.textContaining(english ? 'won’t be added' : 'لن تُضاف'),
            findsOneWidget,
          );
          await tap(find.text(english ? 'Cancel' : 'إلغاء'));
          expect(cart.count, 3);
          expect(find.byType(OrderDetailsScreen), findsOneWidget);
          await tap(preview);
          await tap(find.text(english ? 'Add to cart' : 'أضف إلى السلة'));
          expect(find.byType(CartScreen), findsOneWidget);
          expect(cart.count, 4);
          expect(cart.total, 99);
          expect(cart.items.length, 2);
          expect(
            cart.items
                .singleWhere((line) => line.dish == DemoDish.pizza)
                .quantity,
            2,
          );
          expect(
            cart.items
                .singleWhere((line) => line.dish == DemoDish.burger)
                .quantity,
            2,
          );
          expect(find.byType(CheckoutResultScreen), findsNothing);
          expect(tester.takeException(), isNull);
        });
      }
      testWidgets(
        'Completed demo orders do not reorder unavailable pizza $english/$dark',
        (tester) async {
          await tester.binding.setSurfaceSize(const Size(390, 844));
          addTearDown(() => tester.binding.setSurfaceSize(null));
          await tester.pumpWidget(
            BloomBiteApp(
              english: english,
              dark: dark,
              preview: true,
              previewBoard: 'orders',
            ),
          );
          await tester.pumpAndSettle();
          final orders = find.byType(OrdersScreen);
          final scrolling = find
              .descendant(of: orders, matching: find.byType(Scrollable))
              .first;
          final dish = find.text(english ? 'Pepperoni Pizza' : 'بيتزا بيبروني');
          await tester.scrollUntilVisible(dish, 180, scrollable: scrolling);
          await tester.pumpAndSettle();
          final unavailable = find.text(
            english
                ? 'This demo item isn’t available to reorder'
                : 'إعادة الطلب غير متاحة لهذه الوجبة التجريبية',
          );
          expect(unavailable, findsWidgets);
          expect(find.text(english ? 'Reorder' : 'إعادة الطلب'), findsNothing);
          await tester.tap(dish);
          await tester.pumpAndSettle();
          expect(orders, findsOneWidget);
          expect(find.byType(CartScreen), findsNothing);
          expect(find.byType(OrderDetailsScreen), findsNothing);
          expect(tester.takeException(), isNull);
        },
      );
      for (final size in [const Size(390, 844), const Size(1440, 900)]) {
        testWidgets(
          'Coupon preview and time estimate only $english/$dark $size',
          (tester) async {
            await tester.binding.setSurfaceSize(size);
            addTearDown(() => tester.binding.setSurfaceSize(null));
            await tester.pumpWidget(
              BloomBiteApp(english: english, dark: dark, preview: true),
            );
            await tester.pumpAndSettle();
            Future<void> tap(Finder finder) async {
              await tester.ensureVisible(finder);
              await tester.pumpAndSettle();
              await tester.tap(finder);
              await tester.pumpAndSettle();
            }

            await tap(
              find.bySemanticsLabel(english ? 'Cart (2)' : 'السلة (2)'),
            );
            final cart = tester
                .widget<CartScreen>(find.byType(CartScreen))
                .cart;
            final before = (cart.total, cart.count, cart.discount);
            await tap(
              find.text(
                english ? 'View sample coupons' : 'عرض كوبونات تجريبية',
              ),
            );
            expect(find.byType(CouponsScreen), findsOneWidget);
            expect(
              find.text(english ? 'Preview only' : 'للمعاينة فقط'),
              findsOneWidget,
            );
            expect(find.byType(TextField), findsNothing);
            expect(find.text(english ? 'Apply' : 'تطبيق'), findsNothing);
            await tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
            expect(find.byType(CartScreen), findsOneWidget);
            expect((cart.total, cart.count, cart.discount), before);
            await tap(
              find.text(english ? 'Continue to payment' : 'متابعة الدفع'),
            );
            final unavailable = find.text(
              english
                  ? 'Scheduling isn’t available in this demo.'
                  : 'تحديد موعد التوصيل غير متاح في النسخة التجريبية.',
            );
            expect(unavailable, findsOneWidget);
            expect(
              find.ancestor(
                of: unavailable,
                matching: find.byType(BloomAction),
              ),
              findsNothing,
            );
            await tap(unavailable);
            expect(find.byType(CheckoutScreen), findsOneWidget);
            expect((cart.total, cart.count, cart.discount), before);
            expect(tester.takeException(), isNull);
          },
        );
      }
      testWidgets('Seeded cart, remove and empty $english / $dark', (
        tester,
      ) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(english: english, dark: dark, preview: true),
        );
        await tester.pumpAndSettle();
        await tester.tap(
          find.bySemanticsLabel(english ? 'Cart (2)' : 'السلة (2)'),
        );
        await tester.pumpAndSettle();
        expect(find.byType(CartScreen), findsOneWidget);
        expect(
          find.text(english ? 'Order summary' : 'ملخص الطلب'),
          findsOneWidget,
        );
        await tester.tap(
          find.bySemanticsLabel(
            english
                ? 'Decrease quantity of Margherita Pizza'
                : 'تقليل كمية بيتزا مارغريتا',
          ),
        );
        await tester.pumpAndSettle();
        expect(
          find.text(english ? 'Classic Burger' : 'برجر كلاسيك'),
          findsOneWidget,
        );
        await tester.tap(
          find.bySemanticsLabel(
            english
                ? 'Decrease quantity of Classic Burger'
                : 'تقليل كمية برجر كلاسيك',
          ),
        );
        await tester.pumpAndSettle();
        expect(
          find.text(english ? 'Your cart is empty' : 'سلتك فاضية'),
          findsOneWidget,
        );
        await tester.tap(
          find.text(english ? 'Browse restaurants' : 'تصفّح المطاعم'),
        );
        await tester.pumpAndSettle();
        expect(find.byType(HomeScreen), findsOneWidget);
        expect(
          find.bySemanticsLabel(english ? 'Cart' : 'السلة'),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
      });
      testWidgets('Simulated checkout outcomes $english / $dark', (
        tester,
      ) async {
        await tester.binding.setSurfaceSize(const Size(390, 844));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        await tester.pumpWidget(
          BloomBiteApp(english: english, dark: dark, preview: true),
        );
        await tester.pumpAndSettle();
        await tester.tap(
          find.bySemanticsLabel(english ? 'Cart (2)' : 'السلة (2)'),
        );
        await tester.pumpAndSettle();
        await tester.tap(
          find.bySemanticsLabel(
            english
                ? 'Increase quantity of Classic Burger'
                : 'زيادة كمية برجر كلاسيك',
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(
          find.text(english ? 'Continue to payment' : 'متابعة الدفع'),
        );
        await tester.pumpAndSettle();
        expect(find.byType(CheckoutScreen), findsOneWidget);
        expect(
          find.text(english ? 'Sample estimate only' : 'تقدير تجريبي فقط'),
          findsOneWidget,
        );
        final scheduling = english
            ? 'Scheduling isn’t available in this demo.'
            : 'تحديد موعد التوصيل غير متاح في النسخة التجريبية.';
        expect(find.text(scheduling), findsOneWidget);
        expect(find.text(english ? 'Schedule' : 'تحديد وقت'), findsNothing);
        await tester.tap(find.text(scheduling));
        await tester.pumpAndSettle();
        expect(find.byType(CheckoutScreen), findsOneWidget);
        final cash = find.bySemanticsLabel(
          english ? 'Cash on delivery' : 'الدفع عند الاستلام',
        );
        await tester.tap(cash);
        await tester.pumpAndSettle();
        expect(
          tester.getSemantics(cash).flagsCollection.isSelected.name,
          'isTrue',
        );
        final address = find.bySemanticsLabel(
          english ? 'Home · Sample Lane A' : 'البيت · شارع المثال ألف',
        );
        await tester.tap(address);
        await tester.pumpAndSettle();
        expect(find.byType(AddressesScreen), findsOneWidget);
        expect(find.byType(EditableText), findsNothing);
        await tester.tap(find.bySemanticsLabel(english ? 'Back' : 'رجوع'));
        await tester.pumpAndSettle();
        expect(find.byType(CheckoutScreen), findsOneWidget);
        expect(address, findsOneWidget);
        expect(
          tester.getSemantics(cash).flagsCollection.isSelected.name,
          'isTrue',
        );
        final apple = find.bySemanticsLabel('Apple Pay');
        final confirmOrder = find
            .text(english ? 'Simulate checkout' : 'محاكاة الدفع')
            .last;
        final failure = find.text(
          english ? 'Simulated payment failure' : 'محاكاة تعذّر الدفع',
        );
        await tester.tap(apple);
        await tester.pumpAndSettle();
        expect(find.byType(CheckoutScreen), findsOneWidget);
        expect(failure, findsNothing);
        expect(
          tester.getSemantics(apple).flagsCollection.isSelected.name,
          'isTrue',
        );
        await tester.tap(confirmOrder);
        await tester.pumpAndSettle();
        expect(failure, findsOneWidget);
        await tester.tap(
          find.text(english ? 'Change payment method' : 'تغيير طريقة الدفع'),
        );
        await tester.pumpAndSettle();
        expect(find.byType(CheckoutScreen), findsOneWidget);
        expect(
          tester.getSemantics(apple).flagsCollection.isSelected.name,
          'isTrue',
        );
        await tester.tap(cash);
        await tester.pumpAndSettle();
        expect(
          tester.getSemantics(cash).flagsCollection.isSelected.name,
          'isTrue',
        );
        final checkoutList = find.descendant(
          of: find.byType(CheckoutScreen),
          matching: find.byType(ListView),
        );
        await tester.drag(checkoutList, const Offset(0, -363));
        await tester.pumpAndSettle();
        expect(find.text(english ? '77.00 ₪' : '₪ 77.00'), findsOneWidget);
        expect(
          find.text(
            english
                ? 'Demo only. No order will be placed and you won’t be charged.'
                : 'طلب تجريبي فقط. لن يتم إرسال طلب أو خصم أي مبلغ.',
          ),
          findsOneWidget,
        );
        await tester.tap(
          find.text(english ? 'Simulate checkout' : 'محاكاة الدفع').last,
        );
        await tester.pumpAndSettle();
        expect(find.byType(CheckoutResultScreen), findsOneWidget);
        expect(
          find.text(
            english ? 'Checkout simulation complete' : 'اكتملت محاكاة الدفع',
          ),
          findsOneWidget,
        );
        expect(
          find.text(
            english
                ? 'No order was placed and you weren’t charged.'
                : 'لم يُرسل أي طلب ولم يُخصم أي مبلغ.',
          ),
          findsOneWidget,
        );
        for (final label
            in english
                ? [
                    'Cancel',
                    'Track order live',
                    'Order confirmed!',
                    '0:59',
                    '25 - 35',
                  ]
                : [
                    'إلغاء',
                    'تتبع الطلب مباشرة',
                    'تم تأكيد طلبك!',
                    '0:59',
                    '25 - 35',
                  ]) {
          expect(find.text(label), findsNothing);
        }
        expect(
          find.textContaining('#258741', findRichText: true),
          findsNothing,
        );
        await tester.tap(
          find.text(english ? 'Back to payment' : 'العودة للدفع'),
        );
        await tester.pumpAndSettle();
        expect(find.byType(CheckoutScreen), findsOneWidget);
        final selectedAfterResult = tester.widget<BloomAction>(
          find.byWidgetPredicate(
            (w) =>
                w is BloomAction &&
                w.label ==
                    (english ? 'Cash on delivery' : 'الدفع عند الاستلام'),
          ),
        );
        expect(selectedAfterResult.selected, isTrue);
        await tester.tap(confirmOrder);
        await tester.pumpAndSettle();
        await tester.tap(
          find.text(english ? 'Back to home' : 'العودة للرئيسية'),
        );
        await tester.pumpAndSettle();
        expect(find.byType(HomeScreen), findsOneWidget);
        expect(
          find.bySemanticsLabel(english ? 'Cart (3)' : 'السلة (3)'),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
      });
    }
  }
}

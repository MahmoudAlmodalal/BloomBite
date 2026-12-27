import 'package:bloombite/features/identity/customer_screen.dart';
import 'package:bloombite/features/identity/customer_session.dart';
import 'package:bloombite/features/identity/privacy_notice.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  for (final english in [true, false]) {
    testWidgets('privacy before login and registration, English $english', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(340, 640));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final session = CustomerSession();
      addTearDown(session.dispose);
      await tester.pumpWidget(
        MaterialApp(
          locale: Locale(english ? 'en' : 'ar'),
          supportedLocales: const [Locale('en'), Locale('ar')],
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: CustomerScreen(session: session),
        ),
      );
      await tester.pumpAndSettle();
      final heading = find.text(
        english ? 'Privacy and data retention' : 'الخصوصية والاحتفاظ بالبيانات',
      );
      await tester.ensureVisible(heading);
      await tester.tap(heading);
      await tester.pumpAndSettle();
      expect(
        find.textContaining(
          english
              ? 'no automatic deletion schedule'
              : 'لا يوجد جدول حذف تلقائي',
        ),
        findsOneWidget,
      );
      expect(
        find.textContaining(english ? 'optional' : 'اختياريان'),
        findsOneWidget,
      );
      const email = String.fromEnvironment('BB_SUPPORT_EMAIL');
      if (email.isNotEmpty) expect(find.text(email), findsOneWidget);
      final register = find.text(english ? 'Create account' : 'إنشاء حساب');
      await tester.ensureVisible(register);
      await tester.tap(register);
      await tester.pumpAndSettle();
      expect(heading, findsOneWidget);
      expect(session.user, isNull);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets(
    'driver notice explains optional location and supports copying contact',
    (tester) async {
      const contact = 'help+orders@example.org';
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: PrivacyNotice(driver: true, supportEmail: contact),
            ),
          ),
        ),
      );
      expect(
        tester.widget<SelectableText>(find.byType(SelectableText)).data,
        contact,
      );
      await tester.tap(find.text('Privacy and data retention'));
      await tester.pumpAndSettle();
      expect(
        find.textContaining('during an active delivery is optional'),
        findsOneWidget,
      );
    },
  );

  testWidgets('invalid contact is omitted', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: PrivacyNotice(supportEmail: 'help@example.org?subject=hi'),
        ),
      ),
    );
    expect(find.byType(SelectableText), findsNothing);
  });
}

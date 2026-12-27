import 'package:material_ui/material_ui.dart';

class PrivacyNotice extends StatelessWidget {
  const PrivacyNotice({
    super.key,
    this.driver = false,
    this.supportEmail = const String.fromEnvironment('BB_SUPPORT_EMAIL'),
  });

  final bool driver;
  final String supportEmail;

  @override
  Widget build(BuildContext context) {
    final en = Localizations.localeOf(context).languageCode == 'en';
    final email = supportEmail.trim();
    final valid =
        email.length <= 254 &&
        RegExp(
          r'^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9-]+\.)+[a-z]{2,63}$',
          caseSensitive: false,
        ).hasMatch(email);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        ExpansionTile(
          tilePadding: EdgeInsets.zero,
          title: Text(
            en ? 'Privacy and data retention' : 'الخصوصية والاحتفاظ بالبيانات',
          ),
          expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              en
                  ? 'We use your account details, photo and preferences to manage your profile, delivery addresses and instructions to deliver orders, and access and audit records to protect your account.'
                  : 'نستخدم بيانات الحساب والصورة والتفضيلات لإدارة ملفك، وعنوان التوصيل والتعليمات لتوصيل طلباتك، وسجلات الوصول والتدقيق لحماية حسابك.',
            ),
            const SizedBox(height: 12),
            if (driver)
              Text(
                en
                    ? 'Sharing your location with a customer during an active delivery is optional. You can stop sharing or change permissions in your device settings.'
                    : 'مشاركة موقعك مع العميل أثناء التوصيل اختيارية. يمكنك إيقاف المشاركة أو تغيير الأذونات من إعدادات الجهاز.',
              )
            else
              Text(
                en
                    ? 'Location and notifications are optional. Enter an address manually, read updates in your inbox and change permissions in your device settings.'
                    : 'الوصول إلى موقعك والإشعارات اختياريان. يمكنك إدخال العنوان يدويًا وقراءة التحديثات في صندوق الوارد وتغيير الأذونات في إعدادات الجهاز.',
              ),
            const SizedBox(height: 12),
            Text(
              en
                  ? 'To request closure, sign in to the customer app and open Account. Closing your account signs you out on every device. There is no automatic deletion schedule. After review, we may remove your name, phone, photo, preferences and saved addresses. Your email stays reserved. Order details including delivery destinations, support history, financial records and audit logs remain on file.'
                  : 'لطلب الإغلاق، سجّل الدخول إلى تطبيق العميل وافتح «حسابي». يُنهي الإغلاق جلساتك على كل الأجهزة. لا يوجد جدول حذف تلقائي. بعد المراجعة، قد نحذف اسمك وهاتفك وصورتك وتفضيلاتك وعناوينك المحفوظة. يبقى بريدك محجوزًا ونحتفظ بتفاصيل الطلبات بما فيها مواقع التوصيل وسجل الدعم والسجلات المالية وسجلات التدقيق.',
            ),
          ],
        ),
        if (valid) ...[
          Text(
            en
                ? 'For order or privacy questions, email support at'
                : 'للاستفسار عن طلبك أو خصوصيتك، راسل الدعم عبر',
          ),
          SelectableText(email, textDirection: TextDirection.ltr),
        ],
      ],
    );
  }
}

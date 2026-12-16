import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';

const _cards = [
  (
    'bike',
    'Delivery update example',
    'Sample',
    'Preview a sample order on a static map.',
    'مثال لإشعار التوصيل',
    'مثال',
    'اعرض طلبًا تجريبيًا على خريطة ثابتة.',
    108.0,
    128.0,
  ),
  (
    'tag',
    '30% off at Ramen House',
    '12:40 PM',
    'A special offer on all ramen dishes, today only',
    'خصم ٣٠٪ من رامن هاوس',
    '١٢:٤٠ م',
    'عرض خاص لك على كل أطباق الرامن اليوم فقط',
    146.0,
    146.0,
  ),
  (
    'check',
    'Payment successful',
    '12:05 PM',
    'You paid ₪91 via Apple Pay • Order #BB-2481',
    'تم الدفع بنجاح',
    '١٢:٠٥ م',
    'دفعت ٩١ ₪ عبر Apple Pay • طلب #BB-2481',
    95.0,
    74.0,
  ),
  (
    'star',
    'How was your order?',
    '9:15 PM',
    'Rate your Crispy Wings order and help others choose',
    'كيف كان طلبك؟',
    '٩:١٥ م',
    'قيّم طلبك من كرسبي وينغز وساعد غيرك يختار',
    118.0,
    98.0,
  ),
  (
    'gift',
    '+45 points earned',
    '8:40 PM',
    'Your balance is 320 points = ₪8 off',
    'زادت نقاطك +٤٥',
    '٨:٤٠ م',
    'صار رصيدك ٣٢٠ نقطة = ٨ ₪ خصم',
    74.0,
    74.0,
  ),
  (
    'freeBike',
    'Free delivery all weekend',
    'Sunday',
    'On all participating restaurants, Thursday to Saturday',
    'توصيل مجاني طول الويكند',
    'الأحد',
    'على كل المطاعم المشاركة من الخميس للسبت',
    92.0,
    72.0,
  ),
  (
    'shield',
    'New sign-in',
    'Saturday',
    'Your account was accessed from iPhone 15 • Riyadh',
    'تسجيل دخول جديد',
    'السبت',
    'تم الدخول لحسابك من iPhone 15 • الرياض',
    92.0,
    72.0,
  ),
];

String _glyph(BuildContext context, String name) =>
    'notices-${bbCopy(context, 'ar', 'en')}-dark-$name';

/// Figma 211:762, 357:2453, 338:2351 and 342:3073. No notification permission or account reads.
class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({
    super.key,
    required this.preview,
    this.onTracking,
    this.onRating,
  });
  final bool preview;
  final WidgetBuilder? onTracking, onRating;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final list = <Widget>[];
    for (int i = 0; i < _cards.length; i++) {
      if ([0, 3, 5].contains(i)) {
        final heading = switch (i) {
          0 => bbCopy(context, 'اليوم', 'Today'),
          3 => bbCopy(context, 'أمس', 'Yesterday'),
          _ => bbCopy(context, 'هذا الأسبوع', 'This week'),
        };
        list.add(
          Padding(
            padding: EdgeInsets.only(top: i == 0 ? 0 : 8, bottom: 10),
            child: Semantics(
              header: true,
              child: Text(
                heading,
                style: bbText(12, p.muted, weight: 700, line: 16),
              ),
            ),
          ),
        );
      }
      list.add(_Notice(index: i, onTracking: onTracking, onRating: onRating));
      list.add(const SizedBox(height: 10));
    }
    return BloomPage(
      child: ColoredBox(
        color: Colors.white,
        child: Column(
          children: [
            BloomPageTitle(
              title: bbCopy(context, 'الإشعارات', 'Notifications'),
              preview: preview,
              backGlyph: _glyph(context, 'noticeBack'),
              flipBack: !ar,
              titleShift: ar ? (p.dark ? 8 : 2) : -21,
              height: 69,
              titleSize: 24,
              buttonSize: 42,
              border: p.dark ? null : const Color(0xfff3f4f6),
            ),
            if (ar)
              const Padding(
                padding: EdgeInsets.fromLTRB(20, 9, 20, 0),
                child: _NoticeTabs(),
              ),
            Expanded(
              child: Stack(
                children: [
                  ScrollConfiguration(
                    behavior: ScrollConfiguration.of(context)
                        .copyWith(scrollbars: false),
                    child: ListView(
                      padding: EdgeInsets.fromLTRB(20, ar ? 10 : 9, 20, 36),
                      children: [
                        if (!ar) ...[
                          const _NoticeTabs(),
                          const SizedBox(height: 10),
                        ],
                        ...list,
                      ],
                    ),
                  ),
                  if (preview)
                    Positioned(
                      left: 0,
                      right: 0,
                      bottom: 9,
                      child: IgnorePointer(
                        child: Center(
                          child: Container(
                            width: 134,
                            height: 5,
                            decoration: BoxDecoration(
                              color: p.text,
                              borderRadius: BorderRadius.circular(99),
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _NoticeTabs extends StatelessWidget {
  const _NoticeTabs();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final tabs = [
      bbCopy(context, 'الكل (٣)', 'All (3)'),
      bbCopy(context, 'الطلبات', 'Orders'),
      bbCopy(context, 'العروض', 'Offers'),
      bbCopy(context, 'الحساب', 'Account'),
    ];
    return Container(
      height: 40,
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: p.dark ? const Color(0xFF15181E) : const Color(0xfff9fafb),
        borderRadius: BorderRadius.circular(99),
      ),
      child: Row(
        spacing: 4,
        children: [
          for (int i = 0; i < tabs.length; i++)
            Expanded(
              child: Semantics(
                selected: i == 0,
                enabled: false,
                button: true,
                child: Container(
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: i == 0 ? p.background : Colors.transparent,
                    boxShadow: !p.dark && i == 0
                        ? const [
                            BoxShadow(
                              color: Color(0x0f121726),
                              blurRadius: 8,
                              offset: Offset(0, 2),
                            ),
                          ]
                        : null,
                    borderRadius: BorderRadius.circular(99),
                  ),
                  child: Text(
                    tabs[i],
                    style: bbText(12, i == 0 ? p.text : p.muted, weight: 700),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.index, this.onTracking, this.onRating});
  final int index;
  final WidgetBuilder? onTracking, onRating;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final (
      icon,
      enTitle,
      enTime,
      enBody,
      arTitle,
      arTime,
      arBody,
      enHeight,
      arHeight,
    ) = _cards[index];
    final arLight = ar && !p.dark;
    final unread = index < 3;
    final wash = switch (icon) {
      'bike' => 0xFF2A1517,
      'star' || 'tag' => 0xFF2B2210,
      'check' || 'freeBike' => 0xFF0F2A1C,
      'gift' => 0xFF142036,
      _ => 0xFF15181E,
    };
    final (lightWash, lightInk) = switch (icon) {
      'bike' => (p.wash, p.brand),
      'tag' || 'star' => (const Color(0xfffffbeb), const Color(0xff92400e)),
      'check' ||
      'freeBike' => (const Color(0xfff0fdf4), const Color(0xff15803d)),
      'gift' => (const Color(0xffeff6ff), const Color(0xff1d4ed8)),
      _ => (const Color(0xfff9fafb), arLight ? p.text : p.muted),
    };
    return Stack(
      children: [
        Container(
          constraints: BoxConstraints(minHeight: ar ? arHeight : enHeight),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            color: p.dark && unread ? const Color(0xFF1A1D24) : p.background,
            border: !p.dark
                ? (arLight && index >= 5
                      ? null
                      : Border.all(color: const Color(0xfff3f4f6)))
                : unread || index == 3 || index == 4
                ? Border.all(color: const Color(0xFF20242B))
                : null,
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 12,
            children: [
              Container(
                width: 44,
                height: 44,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: p.dark ? Color(wash) : lightWash,
                ),
                child: BloomGlyph(
                  _glyph(context, icon),
                  size: p.dark ? 20 : 22,
                  color: p.dark ? null : lightInk,
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  spacing: 4,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 4,
                      children: [
                        Expanded(
                          child: Text(
                            ar ? arTitle : enTitle,
                            style: bbText(14, p.text, weight: 700, line: 20),
                          ),
                        ),
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(
                            ar ? arTime : enTime,
                            style: bbText(12, p.muted, line: 16),
                          ),
                        ),
                      ],
                    ),
                    if ((!p.dark && !ar && icon == 'bike') ||
                        (arLight && index >= 5))
                      SizedBox(
                        height: 20,
                        child: FittedBox(
                          alignment: AlignmentDirectional.centerStart,
                          fit: BoxFit.scaleDown,
                          child: Text(
                            ar ? arBody : enBody,
                            maxLines: 1,
                            style: bbText(14, p.secondary, line: 20),
                          ),
                        ),
                      )
                    else
                      Text(
                        ar ? arBody : enBody,
                        style: bbText(14, p.secondary, line: 20),
                      ),
                    if (icon == 'bike')
                      Align(
                        alignment: AlignmentDirectional.centerStart,
                        child: SizedBox(
                          width: 148,
                          height: 40,
                          child: BloomAction(
                            label: bbCopy(
                              context,
                              'معاينة التتبع',
                              'Preview tracking',
                            ),
                            semanticContainer: true,
                            color: p.brand,
                            radius: 99,
                            onTap: onTracking == null
                                ? null
                                : () => showBloomPage(context, onTracking!),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              spacing: 6,
                              children: [
                                Text(
                                  bbCopy(
                                    context,
                                    'معاينة التتبع',
                                    'Preview tracking',
                                  ),
                                  style: bbText(12, p.background, weight: 700),
                                ),
                                BloomGlyph(
                                  _glyph(context, 'track'),
                                  flip: ar,
                                  size: 14,
                                  color: p.dark ? null : Colors.white,
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    if (icon == 'tag')
                      Row(
                        spacing: 10,
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(10),
                            child: Image.asset(
                              'assets/figma/home/restaurant-ramen.png',
                              width: 64,
                              height: 48,
                              fit: BoxFit.cover,
                              excludeFromSemantics: true,
                            ),
                          ),
                          Expanded(
                            child: Text(
                              bbCopy(
                                context,
                                'كود RAMEN30 • ينتهي الليلة',
                                'Code RAMEN30 • Ends tonight',
                              ),
                              style: bbText(12, p.brandText, line: 16),
                            ),
                          ),
                        ],
                      ),
                    if (icon == 'star')
                      Row(
                        mainAxisAlignment: MainAxisAlignment.end,
                        spacing: 4,
                        children: [
                          for (int n = 0; n < 5; n++)
                            BloomGlyph(
                              _glyph(context, 'rating'),
                              size: p.dark ? 18 : 20,
                              color: p.dark ? null : p.border,
                            ),
                        ],
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
        if (unread)
          PositionedDirectional(
            end: 7,
            top: 7,
            child: Semantics(
              label: bbCopy(context, 'غير مقروء', 'Unread'),
              child: Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: p.brand,
                ),
              ),
            ),
          ),
        if (icon == 'star' && onRating != null)
          Positioned.fill(
            child: BloomAction(
              label: bbCopy(context, 'قيّم الطلب', 'Rate order'),
              radius: 20,
              onTap: () => showBloomPage(context, onRating!),
              child: const SizedBox.expand(),
            ),
          ),
      ],
    );
  }
}

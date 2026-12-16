import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../commerce/demo_cart.dart';
import '../home/home_header.dart';

const _fixtureEmail = 'zeinab@almudalal.com';
String _fixtureName(BuildContext context) =>
    bbCopy(context, 'زينب المدلل', 'Zeinab Almudalal');
String _initial(BuildContext context) => bbCopy(context, 'ز', 'Z');

bool _arabicLight(BuildContext context) =>
    !BloomColors.of(context).dark &&
    Directionality.of(context) == TextDirection.rtl;

String accountIcon(BuildContext context, String key) {
  final dark = BloomColors.of(context).dark;
  final lang = bbCopy(context, 'ar', 'en');
  final mode = dark || lang == 'ar' ? 'dark' : 'light';
  final asset = _arabicLight(context) && key == 'bellOutline'
      ? 'outlineBell'
      : key;
  return 'profile-$lang-$mode-$asset';
}

enum AccountSection {
  orders,
  addresses,
  payment,
  coupons,
  notifications,
  settings,
  support,
  favorites,
}

/// Profile fixtures 269:295, 357:5606, 338:4837 and 342:5794.
class AccountScreen extends StatelessWidget {
  const AccountScreen({
    super.key,
    required this.preview,
    required this.cart,
    required this.cartPage,
    required this.destinations,
  });
  final bool preview;
  final DemoCart cart;
  final WidgetBuilder cartPage;
  final Map<AccountSection, WidgetBuilder> destinations;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    final heroHeight = preview ? 240.0 : 202.0;
    final notifications = destinations[AccountSection.notifications];
    void open(WidgetBuilder page) => showBloomPage(context, page);
    return BloomPage(
      expansive: true,
      child: ScrollConfiguration(
        behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
        child: Stack(
          children: [
            ListView(
              padding: const EdgeInsets.only(bottom: 104),
              children: [
                SizedBox(
                  height: heroHeight + 49,
                  child: Stack(
                    children: [
                      Positioned(
                        top: 0,
                        left: 0,
                        right: 0,
                        height: heroHeight,
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            Image.asset(
                              'assets/figma/search/napoli.jpg',
                              fit: BoxFit.cover,
                              alignment: p.dark || arLight
                                  ? Alignment.center
                                  : const Alignment(0, -.08),
                            ),
                            if (p.dark || arLight)
                              const DecoratedBox(
                                decoration: BoxDecoration(
                                  gradient: LinearGradient(
                                    colors: [
                                      Color(0x8C000000),
                                      Color(0x26000000),
                                    ],
                                    begin: Alignment.topCenter,
                                    end: Alignment.bottomCenter,
                                  ),
                                ),
                              )
                            else
                              const ColoredBox(color: Color(0x94FFFFFF)),
                            if (preview)
                              const Positioned(
                                top: 0,
                                left: 0,
                                right: 0,
                                child: BloomPreviewStatus(ink: Colors.white),
                              ),
                            for (final edit in [true, false])
                              PositionedDirectional(
                                start: edit ? 20 : null,
                                end: edit ? null : 20,
                                top: preview ? 56 : 18,
                                child: SizedBox.square(
                                  dimension: 48,
                                  child: BloomAction(
                                    label: edit
                                        ? bbCopy(
                                            context,
                                            'تعديل الملف',
                                            'Edit profile',
                                          )
                                        : bbCopy(
                                            context,
                                            'الإشعارات',
                                            'Notifications',
                                          ),
                                    onTap: edit
                                        ? () => open(
                                            (_) => EditProfileScreen(
                                              preview: preview,
                                            ),
                                          )
                                        : notifications == null
                                        ? null
                                        : () => open(notifications),
                                    radius: 16,
                                    color: edit
                                        ? Color(
                                            arLight ? 0x661A1A1A : 0xFF1A1A1A,
                                          )
                                        : p.background,
                                    child: Stack(
                                      alignment: Alignment.center,
                                      children: [
                                        Center(
                                          child: BloomGlyph(
                                            accountIcon(
                                              context,
                                              edit ? 'edit' : 'bell',
                                            ),
                                            size: 20,
                                            color: arLight
                                                ? (edit ? Colors.white : p.text)
                                                : null,
                                          ),
                                        ),
                                        if (!edit)
                                          PositionedDirectional(
                                            top: 12,
                                            start: arLight ? 11 : null,
                                            end: arLight ? null : 11,
                                            child: Container(
                                              width: arLight ? 7 : 9,
                                              height: arLight ? 7 : 9,
                                              decoration: BoxDecoration(
                                                shape: BoxShape.circle,
                                                color: p.brand,
                                              ),
                                            ),
                                          ),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                      Positioned(
                        top: heroHeight - 40,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        child: Container(
                          padding: const EdgeInsets.fromLTRB(20, 24, 20, 0),
                          decoration: BoxDecoration(
                            color: p.background,
                            borderRadius: const BorderRadius.vertical(
                              top: Radius.circular(24),
                            ),
                          ),
                          child: Align(
                            alignment: AlignmentDirectional.topStart,
                            child: Row(
                              spacing: 8,
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    spacing: 4,
                                    children: [
                                      FittedBox(
                                        alignment:
                                            AlignmentDirectional.centerStart,
                                        fit: BoxFit.scaleDown,
                                        child: Text(
                                          _fixtureName(context),
                                          style: bbText(
                                            24,
                                            p.text,
                                            weight: 800,
                                            line: 32,
                                          ),
                                        ),
                                      ),
                                      Text(
                                        _fixtureEmail,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        textDirection: TextDirection.ltr,
                                        style: bbText(
                                          14,
                                          p.secondary,
                                          line: 17,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                BloomGlyph(
                                  accountIcon(
                                    context,
                                    p.dark || arLight ? 'indicator' : 'chevron',
                                  ),
                                  size: 20,
                                  color: arLight ? p.text : null,
                                  flip:
                                      p.dark &&
                                      Directionality.of(context) ==
                                          TextDirection.ltr,
                                ),
                                const SizedBox(width: 104),
                              ],
                            ),
                          ),
                        ),
                      ),
                      PositionedDirectional(
                        top: heroHeight - 80,
                        end: 20,
                        child: _Avatar(p: p),
                      ),
                    ],
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  child: Column(
                    spacing: 12,
                    children: [
                      Row(
                        spacing: 10,
                        children: [
                          for (final (glyph, amount, label, target) in [
                            (
                              'orders',
                              '36',
                              bbCopy(context, 'إجمالي الطلبات', 'Total orders'),
                              null,
                            ),
                            (
                              p.dark || arLight ? 'location' : 'pin',
                              '5',
                              bbCopy(
                                context,
                                'العناوين المحفوظة',
                                'Saved addresses',
                              ),
                              AccountSection.addresses,
                            ),
                            (
                              'heart',
                              '28',
                              bbCopy(context, 'المفضلة', 'Favorites'),
                              AccountSection.favorites,
                            ),
                          ])
                            Expanded(
                              child: SizedBox(
                                height: 113,
                                child: BloomAction(
                                  radius: 22,
                                  color: p.background,
                                  border: p.dark
                                      ? Colors.transparent
                                      : const Color(0xFFF3F4F6),
                                  shadow: bbShadow,
                                  onTap: destinations[target] == null
                                      ? null
                                      : () => open(destinations[target]!),
                                  child: Column(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    spacing: 6,
                                    children: [
                                      BloomGlyph(
                                        accountIcon(context, glyph),
                                        size: 22,
                                        color: arLight ? p.brand : null,
                                      ),
                                      Text(
                                        amount,
                                        style: bbText(
                                          22,
                                          p.text,
                                          weight: 700,
                                          line: 27,
                                        ),
                                      ),
                                      Text(
                                        label,
                                        textAlign: TextAlign.center,
                                        style: bbText(
                                          12,
                                          p.secondary,
                                          line: 16,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                      _AccountMenu(destinations: destinations),
                    ],
                  ),
                ),
              ],
            ),
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              child: ListenableBuilder(
                listenable: cart,
                builder: (context, _) => BloomNav(
                  active: BloomTab.account,
                  activeWidth: Directionality.of(context) == TextDirection.ltr
                      ? 118
                      : arLight
                      ? 106
                      : 111,
                  count: cart.count,
                  preview: preview,
                  enabledTabs: {
                    BloomTab.home,
                    BloomTab.cart,
                    if (destinations[AccountSection.orders] != null)
                      BloomTab.orders,
                  },
                  onTab: (tab) {
                    switch (tab) {
                      case BloomTab.home:
                        Navigator.of(context)
                            .popUntil((route) => route.isFirst);
                      case BloomTab.cart:
                        open(cartPage);
                      case BloomTab.orders:
                        if (destinations[AccountSection.orders]
                            case final page?) {
                          open(page);
                        }
                      case BloomTab.account:
                        break;
                    }
                  },
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Avatar extends StatelessWidget {
  const _Avatar({required this.p});
  final BloomColors p;
  @override
  Widget build(BuildContext context) => Container(
    width: 104,
    height: 104,
    alignment: Alignment.center,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      color: p.wash,
      border: p.dark || _arabicLight(context)
          ? Border.all(color: p.dark ? p.border : p.background, width: 5)
          : null,
      boxShadow: _arabicLight(context) ? bbShadow : null,
    ),
    child: Text(
      _initial(context),
      style: bbText(44, p.brandText, weight: 800, line: 50),
    ),
  );
}

class _AccountMenu extends StatelessWidget {
  const _AccountMenu({required this.destinations});
  final Map<AccountSection, WidgetBuilder> destinations;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final arLight = _arabicLight(context);
    final menu = [
      (
        AccountSection.orders,
        'bag',
        bbCopy(context, 'طلباتي', 'My orders'),
        bbCopy(context, 'تتبع وإدارة طلباتك', 'Track and manage your orders'),
      ),
      (
        AccountSection.addresses,
        'pin',
        bbCopy(context, 'العناوين', 'Addresses'),
        bbCopy(context, 'إدارة عناوين التوصيل', 'Manage delivery addresses'),
      ),
      (
        AccountSection.payment,
        'card',
        bbCopy(context, 'طرق الدفع', 'Payment methods'),
        bbCopy(context, 'البطاقات والمحافظ الرقمية', 'Cards & digital wallets'),
      ),
      (
        AccountSection.coupons,
        'ticket',
        bbCopy(context, 'العروض والكوبونات', 'Offers & coupons'),
        bbCopy(context, 'اكتشف أحدث العروض', 'Discover the latest offers'),
      ),
      (
        AccountSection.notifications,
        p.dark ? 'outlineBell' : 'bellOutline',
        bbCopy(context, 'الإشعارات', 'Notifications'),
        bbCopy(
          context,
          'إدارة تنبيهات الطلبات والعروض',
          'Manage order and offer alerts',
        ),
      ),
      (
        AccountSection.settings,
        'settings',
        bbCopy(context, 'الإعدادات', 'Settings'),
        bbCopy(context, 'اللغة، المظهر، المزيد', 'Language, appearance, more'),
      ),
      (
        AccountSection.support,
        'headset',
        bbCopy(context, 'المساعدة والدعم', 'Help & support'),
        bbCopy(context, 'نحن هنا لمساعدتك', "We're here to help"),
      ),
    ];
    final line = p.dark || arLight ? p.border : const Color(0xFFF3F4F6);
    final desktop = BloomPage.desktop(MediaQuery.sizeOf(context).width);
    Widget menuTile((AccountSection, String, String, String) item) {
      final (section, glyph, title, subtitle) = item;
      return SizedBox(
        height: desktop ? 84 : 68,
        child: BloomAction(
          onTap: destinations[section] == null
              ? null
              : () => showBloomPage(context, destinations[section]!),
          radius: desktop ? 16 : 8,
          border: desktop ? p.border : null,
          color: desktop ? p.elevated : p.background,
          child: Padding(
            padding: EdgeInsets.symmetric(
              horizontal: desktop || (!p.dark && !arLight) ? 16 : 0,
            ),
            child: Row(
              spacing: 12,
              children: [
                Container(
                  width: 44,
                  height: 44,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: p.dark
                        ? const Color(0xFF22262E)
                        : Color(arLight ? 0xFFF0F1F3 : 0xFFF3F4F6),
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: BloomGlyph(
                    accountIcon(context, glyph),
                    size: 20,
                    color: arLight ? p.text : null,
                  ),
                ),
                Expanded(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 2,
                    children: [
                      Text(
                        title,
                        style: bbText(17, p.text, weight: 700, line: 24),
                      ),
                      Text(
                        subtitle,
                        overflow: TextOverflow.ellipsis,
                        maxLines: 1,
                        style: bbText(12, p.secondary, line: 16),
                      ),
                    ],
                  ),
                ),
                BloomGlyph(
                  accountIcon(context, 'chevron'),
                  size: 14,
                  color: arLight ? p.text : null,
                  flip: p.dark && en,
                ),
              ],
            ),
          ),
        ),
      );
    }

    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: p.dark || arLight ? 15 : 0,
        vertical: p.dark ? 3 : 0,
      ),
      decoration: BoxDecoration(
        color: p.background,
        border: Border.all(
          color: p.dark || arLight ? Colors.transparent : line,
        ),
        boxShadow: arLight ? bbShadow : null,
        borderRadius: BorderRadius.circular(22),
      ),
      child: desktop
          ? Column(
              key: const ValueKey('desktop-account-grid'),
              spacing: 12,
              children: [
                for (var i = 0; i < menu.length; i += 2)
                  Row(
                    spacing: 24,
                    children: [
                      Expanded(child: menuTile(menu[i])),
                      Expanded(
                        child: i + 1 < menu.length
                            ? menuTile(menu[i + 1])
                            : const SizedBox.shrink(),
                      ),
                    ],
                  ),
              ],
            )
          : Column(
              children: [
                for (final (i, item) in menu.indexed) ...[
                  if (i > 0) Divider(height: 1, thickness: 1, color: line),
                  menuTile(item),
                ],
              ],
            ),
    );
  }
}

/// Read-only edit fixtures: 337:576, 357:5754, 338:4957 and 342:5942.
class EditProfileScreen extends StatelessWidget {
  const EditProfileScreen({super.key, required this.preview});
  final bool preview;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    final rtl = Directionality.of(context) == TextDirection.rtl;
    final fields = [
      (
        bbCopy(context, 'الاسم الكامل', 'Full name'),
        _fixtureName(context),
        false,
      ),
      (bbCopy(context, 'البريد الإلكتروني', 'Email'), _fixtureEmail, true),
      (bbCopy(context, 'رقم الجوال', 'Phone number'), '+970 59 123 4567', true),
      (
        bbCopy(context, 'تاريخ الميلاد (اختياري)', 'Date of birth (optional)'),
        bbCopy(context, 'يوم / شهر / سنة', 'Day / Month / Year'),
        false,
      ),
    ];
    return BloomPage(
      child: Stack(
        children: [
          Column(
            children: [
              BloomPageTitle(
                title: bbCopy(context, 'تعديل الملف', 'Edit profile'),
                preview: preview,
                backGlyph: p.dark ? 'coupons-back' : 'cart-back',
                buttonShadow: p.dark ? const [] : bbShadow,
                flipBack: rtl,
                height: 64,
                titleSize: 20,
                buttonSize: 44,
                backRadius: 16,
              ),
              Expanded(
                child: Builder(
                  builder: (context) {
                    final form = ListView(
                      padding: EdgeInsets.fromLTRB(
                        20,
                        p.dark ? 29 : 30,
                        20,
                        116,
                      ),
                      children: [
                        Center(
                          child: SizedBox.square(
                            dimension: 110,
                            child: Stack(
                              children: [
                                Positioned.fill(
                                  child: Container(
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      color: p.wash,
                                      shape: BoxShape.circle,
                                      border: Border.all(
                                        color: p.brand,
                                        width: 2,
                                      ),
                                    ),
                                    child: Text(
                                      _initial(context),
                                      style: bbText(44, p.brand, weight: 800),
                                    ),
                                  ),
                                ),
                                Positioned(
                                  left: rtl ? 4 : 68,
                                  top: rtl ? 75 : 72,
                                  child: Container(
                                    width: 36,
                                    height: 36,
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      color: p.brand,
                                      shape: BoxShape.circle,
                                      border: Border.all(
                                        color: p.background,
                                        width: 3,
                                      ),
                                    ),
                                    child: BloomGlyph(
                                      accountIcon(
                                        context,
                                        'camera',
                                      ).replaceFirst('-light-', '-dark-'),
                                      size: 18,
                                      color: p.dark ? null : Colors.white,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                        SizedBox(height: p.dark ? 24 : 16),
                        Center(
                          child: Text(
                            bbCopy(context, 'تغيير الصورة', 'Change photo'),
                            style: bbText(14, p.brand, weight: 700, line: 20),
                          ),
                        ),
                        for (final (index, (label, value, ltr))
                            in fields.indexed) ...[
                          const SizedBox(height: 16),
                          Text(
                            label,
                            style: bbText(14, p.text, weight: 700, line: 20),
                          ),
                          const SizedBox(height: 8),
                          Container(
                            height: 52,
                            padding: const EdgeInsets.symmetric(horizontal: 16),
                            alignment: AlignmentDirectional.centerStart,
                            decoration: BoxDecoration(
                              color: p.background,
                              border: Border.all(
                                color: index == 0 ? p.brand : p.border,
                                width: index == 0 ? 1.5 : 1,
                              ),
                              borderRadius: BorderRadius.circular(
                                p.dark ? 16 : 14,
                              ),
                            ),
                            child: Text(
                              value,
                              textDirection: ltr ? TextDirection.ltr : null,
                              style: bbText(
                                14,
                                index == 0 ? p.text : p.muted,
                                line: 20,
                              ),
                            ),
                          ),
                        ],
                      ],
                    );
                    return p.dark
                        ? form
                        : BloomLightTopWash(atStart: arLight, child: form);
                  },
                ),
              ),
            ],
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: Container(
              height: preview ? 96 : 76,
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: [Colors.white.withValues(alpha: 0), Colors.white],
                  stops: const [0, .30],
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                ),
              ),
              child: Align(
                alignment: Alignment.topCenter,
                child: SizedBox(
                  height: 54,
                  width: double.infinity,
                  child: BloomAction(
                    color: p.brand,
                    shadow: bbBrandShadow,
                    // Figma returns to Profile without persisting the fixture.
                    onTap: () => Navigator.of(context).maybePop(),
                    child: Center(
                      child: Text(
                        bbCopy(context, 'حفظ التغييرات', 'Save changes'),
                        style: bbText(16, Colors.white, weight: 700, line: 22),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

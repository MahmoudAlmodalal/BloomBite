import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import 'account_screen.dart';
import 'account_shell.dart';

bool _arabicLight(BuildContext context) =>
    !BloomColors.of(context).dark &&
    Directionality.of(context) == TextDirection.rtl;

/// Arabic Light settings 279:576. Account and notification controls are fixtures.
class SettingsScreen extends StatelessWidget {
  const SettingsScreen({
    super.key,
    required this.preview,
    this.onSignOut,
    this.onApplyLanguage,
  });
  final bool preview;
  final WidgetBuilder? onSignOut;
  final ValueChanged<bool>? onApplyLanguage;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    final styled = p.dark || arLight;
    final language = bbCopy(context, 'العربية', 'English');
    final groups = [
      (
        bbCopy(context, 'الحساب', 'Account'),
        [
          (
            styled ? 'person' : 'user',
            bbCopy(context, 'المعلومات الشخصية', 'Personal information'),
            null,
            false,
          ),
          (
            styled ? 'security' : 'settings',
            bbCopy(context, 'كلمة المرور والأمان', 'Password & security'),
            null,
            false,
          ),
        ],
      ),
      (
        bbCopy(context, 'التفضيلات', 'Preferences'),
        [
          ('globe', bbCopy(context, 'اللغة', 'Language'), language, false),
          ('moon', bbCopy(context, 'الوضع الداكن', 'Dark mode'), false, false),
        ],
      ),
      (
        bbCopy(context, 'الإشعارات', 'Notifications'),
        [
          (
            styled ? 'bell' : 'bellOutline',
            bbCopy(context, 'تحديثات الطلبات', 'Order updates'),
            true,
            false,
          ),
          (
            'ticket',
            bbCopy(context, 'العروض والخصومات', 'Offers & discounts'),
            true,
            false,
          ),
          ('mail', bbCopy(context, 'البريد الإلكتروني', 'Email'), false, false),
        ],
      ),
      (
        '',
        [
          (
            styled ? 'logOut' : 'logout',
            bbCopy(context, 'تسجيل الخروج', 'Log out'),
            null,
            true,
          ),
          (
            'trash',
            bbCopy(context, 'حذف الحساب', 'Delete account'),
            null,
            true,
          ),
        ],
      ),
    ];
    return AccountShell(
      preview: preview,
      title: bbCopy(context, 'الإعدادات', 'Settings'),
      lightTopWashAtStart: arLight,
      children: [
        for (final (title, rows) in groups) ...[
          if (title.isNotEmpty) ...[
            Text(title, style: bbText(12, p.muted, weight: 700, line: 16)),
            const SizedBox(height: 8),
          ] else if (styled)
            const SizedBox(height: 16),
          _SettingsGroup(
            items: [
              for (final (icon, label, value, danger) in rows)
                _SettingRow(
                  icon: icon,
                  label: label,
                  value: value,
                  danger: danger,
                  onTap: value == language
                      ? () => showBloomPage(
                          context,
                          (_) => LanguageScreen(
                            preview: preview,
                            onApplyLanguage: onApplyLanguage,
                          ),
                        )
                      : icon == 'logOut' && onSignOut != null
                      ? () => showBloomPage(context, onSignOut!)
                      : null,
                ),
            ],
            bare: p.dark && title.isEmpty,
          ),
          const SizedBox(height: 14),
        ],
        Text(
          bbCopy(context, 'الإصدار 1.0.0', 'Version 1.0.0'),
          textAlign: styled ? TextAlign.center : TextAlign.start,
          style: bbText(12, p.muted, line: 16),
        ),
      ],
    );
  }
}

class _SettingsGroup extends StatelessWidget {
  const _SettingsGroup({required this.items, required this.bare});
  final List<Widget> items;
  final bool bare;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    final line = p.dark || arLight ? p.border : const Color(0xFFF3F4F6);
    return Container(
      decoration: BoxDecoration(
        color: arLight ? p.background : null,
        border: Border.all(color: bare || arLight ? Colors.transparent : line),
        boxShadow: arLight ? bbShadow : null,
        borderRadius: BorderRadius.circular(22),
      ),
      padding: EdgeInsets.symmetric(
        horizontal: 15,
        vertical: (p.dark || arLight) && !bare ? 3 : 0,
      ),
      child: Column(
        children: [
          for (final (i, item) in items.indexed) ...[
            if (i > 0) Divider(height: 1, thickness: 1, color: line),
            item,
          ],
        ],
      ),
    );
  }
}

String _icon(BuildContext context, String icon) =>
    BloomColors.of(context).dark || _arabicLight(context)
    ? 'settings-${bbCopy(context, 'ar', 'en')}-dark-$icon'
    : accountIcon(context, icon);

class _SettingRow extends StatelessWidget {
  const _SettingRow({
    required this.icon,
    required this.label,
    this.value,
    this.danger = false,
    this.onTap,
  });
  final String icon, label;
  final Object? value;
  final bool danger;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    return SizedBox(
      height: 66,
      child: BloomAction(
        color: p.background,
        radius: 8,
        onTap: onTap,
        child: Row(
          spacing: 12,
          children: [
            Container(
              width: 42,
              height: 42,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: p.dark
                    ? const Color(0xFF22262E)
                    : const Color(0xFFF3F4F6),
                borderRadius: BorderRadius.circular(14),
              ),
              child: BloomGlyph(
                _icon(context, icon),
                size: 19,
                color: arLight ? (danger ? p.brand : p.text) : null,
              ),
            ),
            Expanded(
              child: Text(
                label,
                style: bbText(
                  14,
                  danger
                      ? (p.dark
                            ? const Color(0xFFFF8A80)
                            : const Color(0xFFB91C1C))
                      : p.text,
                  weight: 700,
                  line: 20,
                ),
              ),
            ),
            if (value case final bool selected)
              AccountFixtureSwitch(checked: selected)
            else
              Row(
                spacing: 6,
                children: [
                  if (value case final String detail)
                    Text(
                      detail,
                      style: bbText(12, p.muted, weight: 700, line: 16),
                    ),
                  BloomGlyph(
                    _icon(
                      context,
                      value != null && (p.dark || arLight)
                          ? 'chevronSmall'
                          : 'chevron',
                    ),
                    size: 14,
                    flip:
                        p.dark &&
                        Directionality.of(context) == TextDirection.ltr,
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

/// Light language poses 337:903 and 357:6555; Apply only changes this session.
class LanguageScreen extends StatefulWidget {
  const LanguageScreen({
    super.key,
    required this.preview,
    this.onApplyLanguage,
  });
  final bool preview;
  final ValueChanged<bool>? onApplyLanguage;

  @override
  State<LanguageScreen> createState() => _LanguageScreenState();
}

class _LanguageScreenState extends State<LanguageScreen> {
  bool? _pendingArabic;

  @override
  Widget build(BuildContext context) {
    final activeArabic = Directionality.of(context) == TextDirection.rtl;
    final shownArabic = _pendingArabic ?? activeArabic;
    final interactive = widget.onApplyLanguage != null;
    return Directionality(
      textDirection: shownArabic ? TextDirection.rtl : TextDirection.ltr,
      child: Builder(
        builder: (context) =>
            _buildBoard(context, shownArabic, activeArabic, interactive),
      ),
    );
  }

  Widget _buildBoard(
    BuildContext context,
    bool ar,
    bool activeArabic,
    bool interactive,
  ) {
    final p = BloomColors.of(context);
    return AccountShell(
      preview: widget.preview,
      title: bbCopy(context, 'اللغة', 'Language'),
      topPadding: p.dark || interactive ? 29 : 14,
      lightTopWashAtStart: interactive,
      footer: bbCopy(context, 'تطبيق', 'Apply'),
      onFooter: () {
        final nav = Navigator.of(context);
        if (p.dark) {
          nav.maybePop();
        } else {
          nav.popUntil((route) => route.isFirst);
          widget.onApplyLanguage?.call(!ar);
        }
      },
      children: [
        Text(
          bbCopy(context, 'اختر لغة التطبيق', 'Choose app language'),
          style: bbText(20, p.text, weight: 700, line: 28),
        ),
        const SizedBox(height: 16),
        FittedBox(
          alignment: AlignmentDirectional.centerStart,
          fit: BoxFit.scaleDown,
          child: Text(
            bbCopy(
              context,
              'يتغير اتجاه الواجهة تلقائيًا حسب اللغة.',
              'The layout direction changes automatically with the language.',
            ),
            style: bbText(14, p.secondary, line: 20),
          ),
        ),
        for (final (isArabic, mark, title, detail) in [
          (
            true,
            'ع',
            'العربية',
            bbCopy(
              context,
              'Arabic · من اليمين لليسار',
              'Arabic · right-to-left',
            ),
          ),
          (
            false,
            'En',
            'English',
            bbCopy(
              context,
              'الإنجليزية · من اليسار لليمين',
              'English · left-to-right',
            ),
          ),
        ]) ...[
          const SizedBox(height: 16),
          Semantics(
            selected: isArabic == ar,
            enabled: interactive,
            child: BloomAction(
              radius: 22,
              onTap: interactive
                  ? () => setState(() => _pendingArabic = isArabic)
                  : null,
              child: Container(
                height: 79,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: isArabic == ar ? p.wash : p.background,
                  border: Border.all(
                    color: isArabic == ar
                        ? (interactive ? p.brand : const Color(0xFFFFBCB7))
                        : p.border,
                    width: isArabic == ar ? 1.5 : 1,
                  ),
                  borderRadius: BorderRadius.circular(22),
                ),
                child: Row(
                  spacing: 12,
                  children: [
                    Container(
                      width: 44,
                      height: 44,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: interactive
                            ? (isArabic ? p.brand : p.elevated)
                            : ar || !p.dark
                            ? (isArabic == ar ? p.brand : p.elevated)
                            : (isArabic ? p.brand : p.elevated),
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: Text(
                        mark,
                        style: bbText(
                          16,
                          interactive
                              ? (isArabic ? p.background : p.text)
                              : ar || !p.dark
                              ? (isArabic == ar ? p.background : p.text)
                              : (isArabic ? p.background : p.text),
                          weight: 700,
                          line: 19,
                        ),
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
                            detail,
                            textDirection: interactive && ar && isArabic
                                ? TextDirection.ltr
                                : null,
                            style: bbText(12, p.muted, line: 16),
                          ),
                        ],
                      ),
                    ),
                    AccountFixtureRadio(
                      selected: isArabic == activeArabic,
                      size: 24,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ],
    );
  }
}

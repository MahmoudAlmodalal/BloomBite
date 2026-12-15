import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import 'account_screen.dart';
import 'account_shell.dart';

String _darkIcon(BuildContext context, String name) =>
    'addresses-${bbCopy(context, 'ar', 'en')}-dark-$name';

bool _arabicLight(BuildContext context) =>
    !BloomColors.of(context).dark &&
    Directionality.of(context) == TextDirection.rtl;

/// V4 Saved Addresses 279:347, 357:6101, 338:5233, 342:6289. Read-only fixture.
class AddressesScreen extends StatelessWidget {
  const AddressesScreen({
    super.key,
    required this.preview,
    this.confirmToEntry = false,
  });
  final bool preview, confirmToEntry;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    final addresses = arLight
        ? const [
            (
              'home',
              'البيت',
              'حي الرمال، شارع الشهداء، عمارة 12',
              'الطابق 3 • مقابل صيدلية الشفاء',
            ),
            (
              'work',
              'العمل',
              'الرمال الجنوبي، برج الأمل، الطابق 7',
              'مكتب 703',
            ),
            (
              'family',
              'بيت الأهل',
              'تل الهوا، شارع الجامعة، عمارة 4',
              'جنب مسجد الهدى',
            ),
          ]
        : p.dark
        ? [
            (
              'home',
              bbCopy(context, 'البيت', 'Home'),
              bbCopy(
                context,
                'حي المثال، شارع ألف، مبنى ١',
                'Example District, Sample Lane A, Building 1',
              ),
              bbCopy(
                context,
                'الطابق ٢ • عنوان تجريبي',
                'Floor 2 · Fictional address',
              ),
            ),
            (
              'work',
              bbCopy(context, 'العمل', 'Work'),
              bbCopy(
                context,
                'حي المثال، شارع باء، مبنى ٢',
                'Example District, Sample Lane B, Building 2',
              ),
              bbCopy(context, 'مكتب تجريبي ٣', 'Sample Office 3'),
            ),
            (
              'family',
              bbCopy(context, 'بيت الأهل', 'Family home'),
              bbCopy(
                context,
                'حي المثال، شارع جيم، مبنى ٣',
                'Example District, Sample Lane C, Building 3',
              ),
              bbCopy(
                context,
                'بجانب الساحة التجريبية',
                'Beside the sample plaza',
              ),
            ),
          ]
        : [
            (
              'pin',
              'Home',
              'Al Rimal, Al Shuhada St., Building 12',
              'Floor 3 • Opposite Al Shifa Pharmacy',
            ),
            (
              'bag',
              'Work',
              'South Rimal, Al Amal Tower, Floor 7',
              'Office 703',
            ),
            (
              'orders',
              'Family home',
              'Tal Al Hawa, University St., Building 4',
              'Next to Al Huda Mosque',
            ),
          ];
    return AccountShell(
      preview: preview,
      title: bbCopy(context, 'العناوين المحفوظة', 'Saved addresses'),
      topPadding: 21,
      lightTopWashAtStart: arLight,
      onFooter: arLight || confirmToEntry
          ? () => Navigator.of(context).maybePop()
          : null,
      footer: bbCopy(context, 'تأكيد العنوان', 'Confirm address'),
      footerIcon: BloomGlyph(
        p.dark || arLight
            ? _darkIcon(context, 'confirm')
            : accountIcon(context, 'pin'),
        size: 20,
        color: Colors.white,
      ),
      children: [
        for (final (i, (icon, title, description, note))
            in addresses.indexed) ...[
          _AddressCard(
            icon: icon,
            title: title,
            description: description,
            note: note,
            selected: i == 0,
          ),
          const SizedBox(height: 14),
        ],
        SizedBox(
          height: 54,
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (p.dark || arLight)
                CustomPaint(painter: _DashedBorder(p.brand)),
              BloomAction(
                onTap: () => showBloomPage(
                  context,
                  (_) => AddAddressScreen(preview: preview),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  spacing: 8,
                  children: [
                    Text(
                      bbCopy(context, 'إضافة عنوان جديد', 'Add new address'),
                      style: bbText(14, p.brandText, weight: 700, line: 20),
                    ),
                    BloomGlyph(
                      p.dark || arLight
                          ? _darkIcon(context, 'plus')
                          : accountIcon(context, 'orders'),
                      size: 18,
                      color: arLight ? p.brand : null,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _AddressCard extends StatelessWidget {
  const _AddressCard({
    required this.icon,
    required this.title,
    required this.description,
    required this.note,
    required this.selected,
  });
  final String icon, title, description, note;
  final bool selected;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    final iconName = p.dark || arLight
        ? _darkIcon(context, icon)
        : accountIcon(context, icon);
    final editName = p.dark || arLight
        ? _darkIcon(context, 'edit')
        : accountIcon(context, 'edit');
    final edit = Container(
      width: 34,
      height: 34,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: p.background,
        borderRadius: BorderRadius.circular(12),
        border: arLight ? Border.all(color: p.border) : null,
        boxShadow: arLight ? null : bbShadow,
      ),
      child: BloomGlyph(editName, size: 16, color: arLight ? p.text : null),
    );
    return Container(
      constraints: const BoxConstraints(minHeight: 114),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: selected ? p.wash : p.background,
        border: Border.all(
          color: selected ? const Color(0xFFFFBCB7) : p.border,
          width: selected && p.dark ? 1.5 : 1,
        ),
        borderRadius: BorderRadius.circular(p.dark || arLight ? 20 : 22),
      ),
      child: Stack(
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 12,
            children: [
              AccountFixtureRadio(selected: selected),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 3,
                  children: [
                    Wrap(
                      spacing: 6,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          title,
                          style: bbText(17, p.text, weight: 700, line: 24),
                        ),
                        if (selected)
                          Container(
                            height: 20,
                            padding: const EdgeInsets.symmetric(horizontal: 8),
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: p.dark
                                  ? const Color(0xFF0F2A1C)
                                  : const Color(0xFFF0FDF4),
                              borderRadius: BorderRadius.circular(99),
                            ),
                            width: 59,
                            child: Text(
                              bbCopy(context, 'الافتراضي', 'Default'),
                              style: bbText(
                                12,
                                p.dark
                                    ? const Color(0xFF6EE7A0)
                                    : const Color(0xFF15803D),
                                line: 16,
                              ),
                            ),
                          ),
                      ],
                    ),
                    Text(description, style: bbText(12, p.secondary, line: 16)),
                    Text(note, style: bbText(12, p.muted, line: 16)),
                  ],
                ),
              ),
              Column(
                spacing: 8,
                children: [
                  Container(
                    width: 42,
                    height: 42,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: p.wash,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: BloomGlyph(
                      iconName,
                      size: 20,
                      color: arLight ? p.brand : null,
                    ),
                  ),
                  if (p.dark || arLight) edit,
                ],
              ),
              if (!p.dark && !arLight) const SizedBox(width: 34),
            ],
          ),
          if (!p.dark && !arLight)
            PositionedDirectional(bottom: 0, end: 0, child: edit),
        ],
      ),
    );
  }
}

class _DashedBorder extends CustomPainter {
  const _DashedBorder(this.color);
  final Color color;
  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()
      ..addRRect(
        RRect.fromRectAndRadius(
          (Offset.zero & size).deflate(.5),
          const Radius.circular(20),
        ),
      );
    final ink = Paint()
      ..color = color
      ..strokeWidth = 1
      ..style = PaintingStyle.stroke;
    for (final metric in path.computeMetrics()) {
      for (double x = 0; x < metric.length; x += 6) {
        final end = x + 3 < metric.length ? x + 3 : metric.length;
        canvas.drawPath(metric.extractPath(x, end), ink);
      }
    }
  }

  @override
  bool shouldRepaint(_DashedBorder oldDelegate) => color != oldDelegate.color;
}

/// Address entry is a source pose, not a form with writable personal data.
class AddAddressScreen extends StatelessWidget {
  const AddAddressScreen({super.key, required this.preview});
  final bool preview;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final arLight = _arabicLight(context);
    final fields = arLight
        ? const [
            ('الحي والشارع', 'حي الرمال، شارع الشهداء'),
            ('رقم المبنى والطابق', 'عمارة 12، الطابق 3'),
            ('علامة مميزة (اختياري)', 'مقابل صيدلية الشفاء'),
          ]
        : p.dark
        ? [
            (
              bbCopy(context, 'الحي والشارع', 'Area & street'),
              bbCopy(
                context,
                'حي المثال، شارع ألف',
                'Example District, Sample Lane A',
              ),
            ),
            (
              bbCopy(context, 'رقم المبنى والطابق', 'Building & floor'),
              bbCopy(context, 'مبنى ١، الطابق ٢', 'Building 1 · Floor 2'),
            ),
            (
              bbCopy(context, 'علامة مميزة (اختياري)', 'Landmark (optional)'),
              bbCopy(
                context,
                'بجانب الساحة التجريبية',
                'Beside the sample plaza',
              ),
            ),
          ]
        : [
            ('Area & street', 'Al Rimal, Al Shuhada St.'),
            ('Building & floor', 'Building 12 · Floor 3'),
            ('Landmark (optional)', 'Opposite Al Shifa Pharmacy'),
          ];
    return AccountShell(
      preview: preview,
      title: bbCopy(context, 'إضافة عنوان', 'Add address'),
      topPadding: p.dark || arLight ? 29 : 14,
      lightTopWashAtStart: arLight,
      footer: bbCopy(context, 'حفظ العنوان', 'Save address'),
      // The Light prototypes return to the list without saving data.
      onFooter: !p.dark ? () => Navigator.of(context).maybePop() : null,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(22),
          child: SizedBox(
            height: 190,
            child: Stack(
              alignment: Alignment.topCenter,
              children: [
                Positioned.fill(
                  child: ColoredBox(
                    color: const Color(0xFFEDEBE5),
                    child: p.dark || arLight
                        ? SvgPicture.asset(
                            arLight
                                ? 'assets/figma/home-icons/addresses-ar-light-map.svg'
                                : 'assets/figma/home-icons/${_darkIcon(context, 'map')}.svg',
                            fit: BoxFit.cover,
                            semanticsLabel: bbCopy(
                              context,
                              'رسمة لخريطة تجريبية',
                              'Illustration of a sample map',
                            ),
                          )
                        : const Stack(
                            children: [
                              Positioned(
                                left: 0,
                                right: 0,
                                top: 60,
                                height: 14,
                                child: ColoredBox(color: Colors.white),
                              ),
                              Positioned(
                                left: 216,
                                top: 0,
                                bottom: 0,
                                width: 14,
                                child: ColoredBox(color: Colors.white),
                              ),
                              Positioned(
                                left: 88,
                                top: 0,
                                bottom: 0,
                                width: 12,
                                child: ColoredBox(color: Colors.white),
                              ),
                            ],
                          ),
                  ),
                ),
                Positioned(
                  top: p.dark ? 56 : 60,
                  child: p.dark || arLight
                      ? BloomGlyph(
                          _darkIcon(context, 'mapPin'),
                          size: 44,
                          color: arLight ? p.brand : null,
                        )
                      : Container(
                          width: 70,
                          height: 70,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: p.brand,
                          ),
                        ),
                ),
                if (p.dark || arLight)
                  PositionedDirectional(
                    start: 12,
                    bottom: 10,
                    child: Container(
                      width: 40,
                      height: 40,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: p.background,
                      ),
                      child: BloomGlyph(
                        _darkIcon(context, 'globe'),
                        size: 20,
                        color: arLight ? p.text : null,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text(
          bbCopy(context, 'نوع العنوان', 'Address type'),
          style: bbText(17, p.text, weight: 700, line: 24),
        ),
        const SizedBox(height: 16),
        Row(
          spacing: 8,
          children: [
            for (final (index, title) in [
              bbCopy(context, 'البيت', 'Home'),
              bbCopy(context, 'العمل', 'Work'),
              bbCopy(context, 'أخرى', 'Other'),
            ].indexed)
              Container(
                width: ar ? (index == 1 ? 72 : 64) : 71,
                height: 40,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: index == 0 ? p.brand : p.background,
                  border: Border.all(color: index == 0 ? p.brand : p.border),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Text(
                  title,
                  style: bbText(
                    14,
                    index == 0
                        ? p.dark
                              ? p.background
                              : Colors.white
                        : p.text,
                    weight: 700,
                    line: 20,
                  ),
                ),
              ),
          ],
        ),
        for (final (i, (label, value)) in fields.indexed) ...[
          const SizedBox(height: 16),
          AccountFixtureField(
            label: label,
            value: value,
            dim: arLight ? i != 1 : !p.dark || i != 1,
            borderColor: arLight && i == 1 ? p.brand : null,
          ),
        ],
        const SizedBox(height: 16),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              bbCopy(context, 'تعيين كعنوان افتراضي', 'Set as default address'),
              style: bbText(14, p.text, line: 20),
            ),
            const AccountFixtureSwitch(checked: true),
          ],
        ),
      ],
    );
  }
}

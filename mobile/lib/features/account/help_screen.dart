import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import 'account_shell.dart';

/// Local support preview 279:679, 357:6598, 338:5704 and 342:6786.
class HelpScreen extends StatefulWidget {
  const HelpScreen({super.key, required this.preview});
  final bool preview;
  @override
  State<HelpScreen> createState() => _HelpScreenState();
}

class _HelpScreenState extends State<HelpScreen> {
  bool _expanded = true;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final contacts = [
      (
        'chat',
        bbCopy(context, 'محادثة مباشرة', 'Live chat'),
        bbCopy(context, 'متاح 24/7', 'Available 24/7'),
      ),
      ('phone', bbCopy(context, 'اتصل بنا', 'Call us'), '8001234567'),
      (
        'mail',
        bbCopy(context, 'راسلنا', 'Message us'),
        bbCopy(context, 'خلال 24 ساعة', 'Within 24 hours'),
      ),
    ];
    final questions = [
      bbCopy(
        context,
        'طلبي تأخر، شو أعمل؟',
        'My order is late, what should I do?',
      ),
      bbCopy(context, 'كيف ألغي الطلب؟', 'How do I cancel an order?'),
      bbCopy(context, 'كيف أسترد فلوسي؟', 'How do I get a refund?'),
      bbCopy(
        context,
        'في صنف ناقص من طلبي',
        'An item is missing from my order',
      ),
    ];
    final search = bbCopy(context, 'ابحث عن مشكلتك...', 'Search your issue...');
    final answer = p.dark
        ? bbCopy(
            context,
            'تقدر تتابع المندوب مباشرة من صفحة التتبع، وإذا تأخر أكثر من 15 دقيقة عن الوقت المتوقع رح نعوضك بكوبون خصم.',
            "You can follow your driver live from the tracking page, and if it's more than 15 minutes late we'll compensate you with a coupon.",
          )
        : bbCopy(
            context,
            'تقدر تتابع المندوب مباشرة من صفحة التتبع، وإذا تأخر أكثر من 15 دقيقة عن الوقت المتوقع رح نعوضك بكوبون خصم.',
            'You can follow your driver live from the tracking page, and if it is more than 15 minutes late we will compensate you.',
          );
    final arabicLight =
        !p.dark && Directionality.of(context) == TextDirection.rtl;
    return AccountShell(
      preview: widget.preview,
      title: bbCopy(context, 'المساعدة والدعم', 'Help & support'),
      children: [
        BloomAction(
          label: search,
          color: p.background,
          border: p.border,
          radius: p.dark ? 16 : 18,
          shadow: p.dark ? const [] : bbShadow,
          child: SizedBox(
            height: 50,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Row(
                spacing: 10,
                children: [
                  const _HelpGlyph('search'),
                  Text(search, style: bbText(14, p.muted, line: 20)),
                ],
              ),
            ),
          ),
        ),
        SizedBox(height: p.dark || arabicLight ? 33 : 14),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 10,
          children: [
            for (final (kind, label, detail) in contacts)
              Expanded(
                child: _Contact(kind: kind, label: label, detail: detail),
              ),
          ],
        ),
        SizedBox(height: p.dark || arabicLight ? 33 : 14),
        Semantics(
          header: true,
          child: Text(
            bbCopy(context, 'الأسئلة الشائعة', 'FAQs'),
            style: bbText(17, p.text, weight: 700, line: 24),
          ),
        ),
        const SizedBox(height: 14),
        Container(
          padding: EdgeInsets.symmetric(
            horizontal: 15,
            vertical: p.dark ? 3 : 0,
          ),
          decoration: BoxDecoration(
            color: p.background,
            border: p.dark ? null : Border.all(color: p.border),
            borderRadius: BorderRadius.circular(22),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (int i = 0; i < questions.length; i++) ...[
                if (i > 0) Divider(height: 1, thickness: 1, color: p.border),
                BloomAction(
                  label: questions[i],
                  selected: i == 0 ? _expanded : null,
                  radius: 10,
                  onTap: i == 0 && !p.dark
                      ? () => setState(() => _expanded = !_expanded)
                      : null,
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      minHeight: i == 0 && _expanded ? 42 : 48,
                    ),
                    child: Row(
                      spacing: 5,
                      children: [
                        Expanded(
                          child: Text(
                            questions[i],
                            style: bbText(14, p.text, weight: 700, line: 20),
                          ),
                        ),
                        _HelpGlyph(
                          'down',
                          size: 18,
                          mutedDark: i != 0 || !_expanded,
                        ),
                      ],
                    ),
                  ),
                ),
                if (i == 0 && _expanded)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 14),
                    child: Text(
                      answer,
                      style: bbText(p.dark ? 11 : 12, p.secondary, line: 16),
                      semanticsLabel:
                          '${bbCopy(context, 'مثال توضيحي فقط، لا توجد خدمة أو تعويض فعلي.', 'Demo answer only, no live service or compensation.')} $answer',
                    ),
                  ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 14),
        BloomAction(
          color: Color(p.dark ? 0xFF2A1517 : 0xFFFFF1F0),
          radius: p.dark ? 20 : 22,
          child: Container(
            constraints: const BoxConstraints(minHeight: 70),
            padding: const EdgeInsets.fromLTRB(13, 10, 13, 10),
            child: Row(
              spacing: 10,
              children: [
                const _Badge('receipt'),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 2,
                    children: [
                      Text(
                        bbCopy(
                          context,
                          'مشكلة في طلب سابق؟',
                          'Problem with a past order?',
                        ),
                        style: bbText(14, p.text, weight: 700, line: 20),
                      ),
                      Text(
                        bbCopy(
                          context,
                          'اختر الطلب واكتب لنا المشكلة',
                          'Choose the order and tell us the problem',
                        ),
                        style: bbText(12, p.secondary, line: 16),
                      ),
                    ],
                  ),
                ),
                const _HelpGlyph('chevron', size: 18),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _Contact extends StatelessWidget {
  const _Contact({
    required this.kind,
    required this.label,
    required this.detail,
  });
  final String kind, label, detail;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return BloomAction(
      color: p.background,
      border: p.dark ? null : p.border,
      radius: p.dark ? 20 : 22,
      child: SizedBox(
        height: 118,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.start,
          spacing: 6,
          children: [
            const SizedBox(height: 7),
            _Badge(kind),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 2),
              child: Text(
                label,
                textAlign: TextAlign.center,
                style: bbText(14, p.text, weight: 700, line: 20),
              ),
            ),
            Text(
              detail,
              textDirection: kind == 'phone' ? TextDirection.ltr : null,
              textAlign: TextAlign.center,
              style: bbText(12, p.muted, line: 16),
            ),
          ],
        ),
      ),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge(this.kind);
  final String kind;
  @override
  Widget build(BuildContext context) {
    final dark = BloomColors.of(context).dark;
    return Container(
      width: 42,
      height: 42,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(14),
        color: Color(
          kind == 'phone'
              ? (dark ? 0xFF0F2A1C : 0xFFF0FDF4)
              : (dark ? 0xFF2A1517 : 0xFFFFF1F0),
        ),
      ),
      child: _HelpGlyph(kind),
    );
  }
}

class _HelpGlyph extends StatelessWidget {
  const _HelpGlyph(this.kind, {this.size = 20, this.mutedDark = false});
  final String kind;
  final double size;
  final bool mutedDark;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    if (p.dark) {
      return BloomGlyph(
        'help-${bbCopy(context, 'ar', 'en')}-dark-$kind',
        size: size,
        color: mutedDark ? p.muted : null,
        flip:
            kind == 'chevron' &&
            Directionality.of(context) == TextDirection.ltr,
      );
    }
    if (Directionality.of(context) == TextDirection.rtl) {
      return BloomGlyph(
        'help-ar-dark-$kind',
        size: size,
        color: switch (kind) {
          'phone' => const Color(0xFF15803D),
          'search' || 'chevron' => p.text,
          'down' => p.muted,
          _ => p.brandText,
        },
      );
    }
    final name = switch (kind) {
      'chat' => 'headset',
      'mail' => 'mail',
      'down' || 'chevron' => 'chevron',
      _ => 'orders',
    };
    final glyph = BloomGlyph(
      'profile-en-light-$name',
      size: size,
      color: kind == 'phone'
          ? const Color(0xFF15803D)
          : kind == 'chat' || kind == 'mail'
          ? p.brand
          : null,
    );
    return kind == 'down' ? RotatedBox(quarterTurns: 3, child: glyph) : glyph;
  }
}

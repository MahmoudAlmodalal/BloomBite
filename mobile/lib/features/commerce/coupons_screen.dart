import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';

const _offers = [
  (
    code: 'BLOOM15',
    key: 'ticket',
    ar: 'خصم 15%',
    en: '15% OFF',
    ruleAr: 'على أول طلب لك • حتى 25 ₪',
    ruleEn: 'On your first order • up to ₪25',
    endAr: 'ينتهي 31 ديسمبر',
    endEn: 'Ends Dec 31',
    light: 0xFFEC0800,
    dark: 0xFFE5342A,
  ),
  (
    code: 'FREEDEL',
    key: 'deliveryTicket',
    ar: 'توصيل مجاني',
    en: 'Free delivery',
    ruleAr: 'للطلبات فوق 50 ₪',
    ruleEn: 'For orders over ₪50',
    endAr: 'ينتهي خلال 3 أيام',
    endEn: 'Ends in 3 days',
    light: 0xFF15803D,
    dark: 0xFF6EE7A0,
  ),
  (
    code: 'PIZZA30',
    key: 'pizzaTicket',
    ar: 'خصم 30% على البيتزا',
    en: '30% off pizza',
    ruleAr: 'من مطاعم مختارة',
    ruleEn: 'From selected restaurants',
    endAr: 'ينتهي الليلة',
    endEn: 'Ends tonight',
    light: 0xFF92400E,
    dark: 0xFFF5C46B,
  ),
];

/// Fixed Figma boards. A code can be copied locally; it is never applied.
class CouponsScreen extends StatefulWidget {
  const CouponsScreen({super.key, required this.preview});
  final bool preview;
  @override
  State<CouponsScreen> createState() => _CouponsScreenState();
}

class _CouponsScreenState extends State<CouponsScreen> {
  String _notice = '';
  Future<void> _copy(String code) async {
    final copied = bbCopy(context, 'تم نسخ $code', '$code copied');
    final failed = bbCopy(
      context,
      'تعذّر نسخ $code. حدّد الكود لنسخه.',
      'Could not copy $code. Select the code to copy it.',
    );
    try {
      await Clipboard.setData(ClipboardData(text: code));
      if (mounted) setState(() => _notice = copied);
    } on Exception {
      if (mounted) setState(() => _notice = failed);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final prefix = p.dark ? 'coupons-dark-${en ? 'en' : 'ar'}' : 'coupons';
    return BloomPage(
      child: Column(
        children: [
          BloomPageTitle(
            preview: widget.preview,
            title: bbCopy(context, 'العروض والكوبونات', 'Offers & coupons'),
            backGlyph: 'coupons-back',
            flipBack: !en,
            height: 64,
            titleSize: 20,
            buttonSize: 44,
            backRadius: 16,
            buttonShadow: bbShadow,
          ),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 36),
              children: [
                _CouponEntry(prefix: prefix),
                const SizedBox(height: 14),
                Semantics(
                  header: true,
                  child: Text(
                    bbCopy(context, 'كوبونات متاحة لك', 'Available coupons'),
                    style: bbText(17, p.text, weight: 700, line: 24),
                  ),
                ),
                for (final (i, offer) in _offers.indexed) ...[
                  const SizedBox(height: 14),
                  _CouponCard(
                    prefix: prefix,
                    title: en ? offer.en : offer.ar,
                    detail: en ? offer.ruleEn : offer.ruleAr,
                    expiry: en ? offer.endEn : offer.endAr,
                    paint: Color(p.dark ? offer.dark : offer.light),
                    art: p.dark ? offer.key : 'offer',
                    code: offer.code,
                    tabWidth: p.dark || i == 0 ? 88 : 85,
                    copy: () => _copy(offer.code),
                  ),
                ],
                if (_notice.isNotEmpty)
                  Semantics(
                    liveRegion: true,
                    label: _notice,
                    child: const SizedBox(height: 1),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _CouponEntry extends StatelessWidget {
  const _CouponEntry({required this.prefix});
  final String prefix;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final hint = bbCopy(context, 'أدخل كود الخصم', 'Enter promo code');
    return Container(
      height: 54,
      padding: EdgeInsetsDirectional.fromSTEB(p.dark ? 6 : 7, 0, 16, 0),
      decoration: BoxDecoration(
        color: p.background,
        border: Border.all(color: p.dark ? p.border : const Color(0xFFF3F4F6)),
        borderRadius: BorderRadius.circular(p.dark ? 16 : 22),
        boxShadow: p.dark ? null : bbShadow,
      ),
      child: Row(
        spacing: 10,
        children: [
          BloomGlyph('$prefix-${p.dark ? 'promo' : 'ticket'}', size: 20),
          Expanded(
            child: Semantics(
              label: hint,
              child: TextField(
                enableSuggestions: false,
                autocorrect: false,
                maxLines: 1,
                style: bbText(14, p.text, line: 20),
                decoration: InputDecoration(
                  hintText: hint,
                  hintStyle: bbText(14, p.muted, line: 20),
                  isDense: true,
                  border: InputBorder.none,
                  contentPadding: EdgeInsets.zero,
                ),
              ),
            ),
          ),
          SizedBox(
            width: 75,
            height: 40,
            child: BloomAction(
              color: p.brand,
              radius: p.dark ? 12 : 16,
              child: Center(
                child: Text(
                  bbCopy(context, 'تطبيق', 'Apply'),
                  style: bbText(14, Colors.white, weight: 700, line: 20),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CouponCard extends StatelessWidget {
  const _CouponCard({
    required this.prefix,
    required this.title,
    required this.detail,
    required this.expiry,
    required this.code,
    required this.art,
    required this.paint,
    required this.tabWidth,
    required this.copy,
  });
  final String prefix, title, detail, expiry, code, art;
  final Color paint;
  final double tabWidth;
  final VoidCallback copy;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final stub = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        SizedBox(
          height: 70,
          width: 1,
          child: CustomPaint(painter: _Perforations(p.border)),
        ),
        SizedBox(
          width: tabWidth - 1,
          height: 70,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            spacing: 4,
            children: [
              SelectableText(
                code,
                textDirection: TextDirection.ltr,
                style: bbText(13, p.brandText, weight: 700, line: 16),
              ),
              SizedBox(
                width: p.dark ? 64 : 60,
                height: 24,
                child: BloomAction(
                  onTap: copy,
                  label: bbCopy(context, 'نسخ $code', 'Copy $code'),
                  color: p.wash,
                  radius: 99,
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    textDirection: TextDirection.ltr,
                    spacing: 4,
                    children: [
                      if (!p.dark) BloomGlyph('$prefix-copy', size: 12),
                      Text(
                        bbCopy(context, 'نسخ', 'Copy'),
                        style: bbText(12, p.brandText, line: 16),
                      ),
                      if (p.dark) BloomGlyph('$prefix-copy', size: 12),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
    // Light uses the Arabic master’s ticket polarity; dark variants use their captured direction.
    return Container(
      constraints: const BoxConstraints(minHeight: 106),
      decoration: BoxDecoration(
        color: p.background,
        border: Border.all(color: p.border),
        borderRadius: BorderRadius.circular(p.dark ? 20 : 22),
      ),
      child: Row(
        children: [
          Expanded(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 4,
                children: [
                  Row(
                    spacing: 8,
                    children: [
                      Container(
                        width: 36,
                        height: 36,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: paint,
                          borderRadius: BorderRadius.circular(p.dark ? 12 : 14),
                        ),
                        child: BloomGlyph('$prefix-$art', size: 18),
                      ),
                      Flexible(
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          alignment: AlignmentDirectional.centerStart,
                          child: Text(
                            title,
                            maxLines: 1,
                            style: bbText(17, p.text, weight: 700, line: 24),
                          ),
                        ),
                      ),
                    ],
                  ),
                  Text(detail, style: bbText(12, p.secondary, line: 16)),
                  Text(expiry, style: bbText(12, p.muted, line: 16)),
                ],
              ),
            ),
          ),
          Directionality(
            textDirection: en ? TextDirection.ltr : TextDirection.rtl,
            child: stub,
          ),
        ],
      ),
    );
  }
}

class _Perforations extends CustomPainter {
  const _Perforations(this.color);
  final Color color;
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1;
    for (double y = 0; y < size.height; y += 5) {
      canvas.drawLine(Offset(.5, y), Offset(.5, y + 2), paint);
    }
  }

  @override
  bool shouldRepaint(_Perforations oldDelegate) => color != oldDelegate.color;
}

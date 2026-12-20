import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../promotions/coupon_copy.dart';
import '../promotions/promotions_repository.dart';

const _offers = [
  (
    code: 'BLOOM15',
    key: 'ticket',
    ar: 'خصم 15%',
    en: '15% OFF',
    ruleAr: 'على أول طلب لك • حتى 25 ₪',
    ruleEn: 'On your first order • up to ₪25',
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
    light: 0xFF92400E,
    dark: 0xFFF5C46B,
  ),
];

/// Offers & coupons screen. Preview keeps fixed Figma boards; live mode fetches active campaigns.
class CouponsScreen extends StatefulWidget {
  const CouponsScreen({
    super.key,
    required this.preview,
    this.repository,
  });

  final bool preview;
  final PromotionsRepository? repository;

  @override
  State<CouponsScreen> createState() => _CouponsScreenState();
}

class _CouponsScreenState extends State<CouponsScreen> {
  String _notice = '';
  List<CouponOffer> _liveOffers = const [];
  bool _loading = false;
  bool _failed = false;
  String? _locale;
  int _loadSeq = 0;

  bool get _isLive => !widget.preview && widget.repository != null;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_isLive) return;
    final locale = Directionality.of(context) == TextDirection.ltr ? 'en' : 'ar';
    if (_locale != locale) {
      _locale = locale;
      _loadOffers(locale);
    }
  }

  Future<void> _loadOffers(String locale) async {
    final repo = widget.repository;
    if (repo == null) return;
    final seq = ++_loadSeq;
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final items = await repo.coupons(locale: locale);
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        _liveOffers = items;
        _loading = false;
      });
    } catch (_) {
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        _failed = true;
        _loading = false;
      });
    }
  }

  Future<void> _copyLive(CouponOffer offer) async {
    final repo = widget.repository;
    final locale = _locale ?? (Directionality.of(context) == TextDirection.ltr ? 'en' : 'ar');
    if (repo != null) {
      try {
        final refreshed = await repo.coupons(locale: locale);
        if (!mounted) return;
        final stillLive = refreshed.any((c) => c.code == offer.code);
        if (!stillLive) {
          setState(() {
            _liveOffers = refreshed;
            _notice = bbCopy(
              context,
              'هذا العرض لم يعد متاحًا.',
              'This offer is no longer available.',
            );
          });
          return;
        }
        setState(() => _liveOffers = refreshed);
      } catch (_) {
        if (!mounted) return;
        setState(() {
          _notice = bbCopy(
            context,
            'تعذّر التحقق من العرض. حاول مجددًا.',
            'Could not verify this offer. Please try again.',
          );
        });
        return;
      }
    }
    await _copy(offer.code);
  }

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
            child: _isLive
                ? _buildLiveBody(context, p, prefix)
                : _buildPreviewBody(context, p, prefix, en),
          ),
        ],
      ),
    );
  }

  Widget _buildLiveBody(
    BuildContext context,
    BloomColors p,
    String prefix,
  ) {
    final locale = _locale ?? (Directionality.of(context) == TextDirection.ltr ? 'en' : 'ar');
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 36),
      children: [
        if (_notice.isNotEmpty)
          Semantics(
            liveRegion: true,
            child: Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(
                _notice,
                style: bbText(14, p.brandText, weight: 700, line: 20),
              ),
            ),
          ),
        if (_loading)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 24),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (_failed)
          Column(
            spacing: 12,
            children: [
              Text(
                bbCopy(
                  context,
                  'تعذّر تحميل العروض المتاحة.',
                  'Could not load available offers.',
                ),
                style: bbText(15, p.text, weight: 700, line: 22),
              ),
              FilledButton(
                onPressed: () => _loadOffers(locale),
                child: Text(bbCopy(context, 'إعادة المحاولة', 'Retry')),
              ),
            ],
          )
        else if (_liveOffers.isEmpty)
          Container(
            key: const ValueKey('coupons-empty'),
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: p.wash,
              border: Border.all(color: p.border),
              borderRadius: BorderRadius.circular(18),
            ),
            child: Text(
              bbCopy(
                context,
                'لا توجد عروض متاحة حاليًا.',
                'No offers available right now.',
              ),
              textAlign: TextAlign.center,
              style: bbText(15, p.secondary, weight: 700, line: 22),
            ),
          )
        else ...[
          Row(
            children: [
              Expanded(
                child: Semantics(
                  header: true,
                  child: Text(
                    bbCopy(context, 'العروض المتاحة', 'Available offers'),
                    style: bbText(17, p.text, weight: 700, line: 24),
                  ),
                ),
              ),
              TextButton(
                onPressed: () => _loadOffers(locale),
                child: Text(bbCopy(context, 'تحديث', 'Refresh')),
              ),
            ],
          ),
          for (final offer in _liveOffers) ...[
            const SizedBox(height: 14),
            _LiveCouponCard(
              prefix: prefix,
              offer: offer,
              copy: () => _copyLive(offer),
            ),
          ],
        ],
      ],
    );
  }

  Widget _buildPreviewBody(
    BuildContext context,
    BloomColors p,
    String prefix,
    bool en,
  ) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 36),
      children: [
        _CouponNotice(prefix: prefix),
        if (_notice.isNotEmpty)
          Semantics(
            liveRegion: true,
            child: Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text(
                _notice,
                style: bbText(14, p.brandText, weight: 700, line: 20),
              ),
            ),
          ),
        const SizedBox(height: 14),
        Semantics(
          header: true,
          child: Text(
            bbCopy(
              context,
              'أمثلة على الكوبونات',
              'Sample coupon codes',
            ),
            style: bbText(17, p.text, weight: 700, line: 24),
          ),
        ),
        for (final (i, offer) in _offers.indexed) ...[
          const SizedBox(height: 14),
          _CouponCard(
            prefix: prefix,
            title: en ? offer.en : offer.ar,
            detail: en ? offer.ruleEn : offer.ruleAr,
            paint: Color(p.dark ? offer.dark : offer.light),
            art: p.dark ? offer.key : 'offer',
            code: offer.code,
            tabWidth: p.dark || i == 0 ? 88 : 85,
            copy: () => _copy(offer.code),
          ),
        ],
      ],
    );
  }
}

class _LiveCouponCard extends StatelessWidget {
  const _LiveCouponCard({
    required this.prefix,
    required this.offer,
    required this.copy,
  });

  final String prefix;
  final CouponOffer offer;
  final VoidCallback copy;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final minLabel = bbCopy(
      context,
      'الحد الأدنى: ${offer.minimumSpend} ${offer.currency}',
      'Min spend: ${offer.minimumSpend} ${offer.currency}',
    );
    final targetsLabel = bbCopy(
      context,
      'المؤهل: ${offer.targets}',
      'Eligible: ${offer.targets}',
    );
    return _CouponCard(
      prefix: prefix,
      title: offer.title,
      detail: offer.benefit,
      extraDetails: [
        targetsLabel,
        minLabel,
        offer.usage,
        formatOfferExpiry(context, offer.expiresAt),
        if (offer.terms.trim().isNotEmpty) offer.terms,
      ],
      paint: p.brand,
      art: p.dark ? 'ticket' : 'offer',
      code: offer.code,
      tabWidth: 96,
      copy: copy,
    );
  }
}

class _CouponNotice extends StatelessWidget {
  const _CouponNotice({required this.prefix});
  final String prefix;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.wash,
        border: Border.all(color: p.border),
        borderRadius: BorderRadius.circular(18),
      ),
      child: Row(
        spacing: 10,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          BloomGlyph('$prefix-${p.dark ? 'promo' : 'ticket'}', size: 20),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 4,
              children: [
                Text(
                  bbCopy(context, 'للمعاينة فقط', 'Preview only'),
                  style: bbText(15, p.text, weight: 800, line: 22),
                ),
                Text(
                  bbCopy(
                    context,
                    'بتقدر تنسخ الأكواد التجريبية، لكن ما بتقدر تستخدمها لتغيير مجموع السلة.',
                    'You can copy the sample codes, but they can’t be redeemed and won’t change the cart total.',
                  ),
                  style: bbText(14, p.secondary, line: 20),
                ),
              ],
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
    this.extraDetails = const [],
    required this.code,
    required this.art,
    required this.paint,
    required this.tabWidth,
    required this.copy,
  });
  final String prefix, title, detail, code, art;
  final List<String> extraDetails;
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
              SelectionArea(
                child: Text(
                  code,
                  textDirection: TextDirection.ltr,
                  style: bbText(13, p.brandText, weight: 700, line: 16),
                ),
              ),
              SizedBox(
                width: p.dark ? 64 : 60,
                height: 44,
                child: Semantics(
                  container: true,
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
                  for (final extra in extraDetails)
                    Text(extra, style: bbText(12, p.muted, line: 16)),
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

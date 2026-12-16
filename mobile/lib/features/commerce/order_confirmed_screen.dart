import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';

class OrderConfirmedScreen extends StatelessWidget {
  const OrderConfirmedScreen({
    super.key,
    required this.preview,
    this.onCancelled,
    this.onTracking,
  });
  final bool preview;
  final WidgetBuilder? onCancelled, onTracking;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    void home() => Navigator.of(context).popUntil((route) => route.isFirst);
    final controlsOnRight = en;
    return BloomPage(
      child: SingleChildScrollView(
        child: SizedBox(
          height: preview ? 844 : 804,
          child: Stack(
            alignment: Alignment.topCenter,
            children: [
              Positioned(
                top: preview ? 0 : -40,
                child: _Celebration(p: p, en: en),
              ),
              if (preview)
                const Positioned(
                  top: 0,
                  left: 0,
                  right: 0,
                  child: BloomPreviewStatus(),
                ),
              for (final close in [true, false])
                Positioned(
                  left: close != controlsOnRight ? 20 : null,
                  right: close == controlsOnRight ? 20 : null,
                  top: preview ? 54 : 14,
                  child: SizedBox.square(
                    dimension: 44,
                    child: BloomAction(
                      label: close
                          ? bbCopy(context, 'إغلاق', 'Close')
                          : bbCopy(context, 'مشاركة', 'Share'),
                      color: p.background,
                      shadow: bbShadow,
                      radius: 16,
                      onTap: close ? home : null,
                      child: Center(
                        child: _icon(context, close ? 'close' : 'share', 20),
                      ),
                    ),
                  ),
                ),
              Positioned(
                left: 20,
                right: 20,
                top: preview ? 318 : 278,
                child: Column(
                  spacing: 6,
                  children: [
                    Semantics(
                      header: true,
                      child: Text(
                        bbCopy(context, 'تم تأكيد طلبك!', 'Order confirmed!'),
                        style: bbText(28, p.text, weight: 800, line: 40),
                      ),
                    ),
                    Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(
                            text: bbCopy(context, 'رقم الطلب ', 'Order '),
                          ),
                          const TextSpan(text: '\u2066#258741\u2069'),
                          TextSpan(
                            text: bbCopy(
                              context,
                              ' • من مطعمين',
                              ' • from 2 restaurants',
                            ),
                          ),
                        ],
                      ),
                      style: bbText(14, p.secondary, line: 20),
                      textAlign: TextAlign.center,
                    ),
                  ],
                ),
              ),
              Positioned(
                top: preview ? 398 : 358,
                left: en ? (p.dark ? 4.5 : 8) : null,
                child: _CancelPose(
                  p: p,
                  en: en,
                  onCancel: onCancelled == null
                      ? null
                      : () => showBloomPage(context, onCancelled!),
                ),
              ),
              Positioned(
                left: 20,
                right: 20,
                top: preview ? 456 : 416,
                child: _StatusCard(p: p, en: en),
              ),
              Positioned(
                top: preview ? 650 : 610,
                left: 20,
                right: 20,
                child: SizedBox(
                  height: 42,
                  child: BloomAction(
                    color: p.wash,
                    radius: 99,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      child: Row(
                        spacing: 8,
                        children: [
                          _icon(context, 'note', 18),
                          Text(
                            bbCopy(
                              context,
                              'أضف ملاحظة للمندوب',
                              'Add a note for the driver',
                            ),
                            style: bbText(
                              12,
                              p.secondary,
                              weight: 700,
                              line: 16,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
              Positioned(
                top: preview ? 712 : 672,
                left: 20,
                right: 20,
                child: Column(
                  spacing: 6,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SizedBox(
                      height: 54,
                      child: BloomAction(
                        color: p.brand,
                        shadow: bbBrandShadow,
                        onTap: onTracking == null
                            ? null
                            : () => showBloomPage(context, onTracking!),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          spacing: 8,
                          children: [
                            Text(
                              bbCopy(
                                context,
                                'تتبع الطلب مباشرة',
                                'Track order live',
                              ),
                              style: bbText(
                                16,
                                Colors.white,
                                weight: 700,
                                line: 22,
                              ),
                            ),
                            _icon(context, 'track', 20),
                          ],
                        ),
                      ),
                    ),
                    SizedBox(
                      height: 44,
                      child: BloomAction(
                        onTap: home,
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          spacing: 8,
                          children: [
                            Text(
                              bbCopy(
                                context,
                                'العودة إلى الرئيسية',
                                'Back to Home',
                              ),
                              style: bbText(14, p.text, weight: 700, line: 20),
                            ),
                            _icon(context, 'home', 18),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

BloomGlyph _icon(BuildContext context, String name, double size) {
  final dark = BloomColors.of(context).dark;
  final en = Directionality.of(context) == TextDirection.ltr;
  return BloomGlyph(
    'confirmation${!dark
        ? ''
        : en
        ? '-dark-en'
        : '-dark-ar'}-$name',
    size: size,
  );
}

class _Celebration extends StatelessWidget {
  const _Celebration({required this.p, required this.en});
  final BloomColors p;
  final bool en;
  @override
  Widget build(BuildContext context) {
    final confetti = !p.dark
        ? 'confetti'
        : en
        ? 'dark-confetti'
        : 'dark-ar-confetti';
    return IgnorePointer(
      child: ExcludeSemantics(
        child: SizedBox(
          width: 390,
          height: 380,
          child: Stack(
            children: [
              Positioned(
                left: 25,
                top: 40,
                child: Container(
                  width: 340,
                  height: 340,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: RadialGradient(
                      colors: [p.wash, p.wash, p.wash.withValues(alpha: 0)],
                      stops: const [0, .48, 1],
                    ),
                  ),
                ),
              ),
              if (p.dark)
                Positioned(
                  top: 96,
                  left: 90,
                  child: Container(
                    width: 210,
                    height: 210,
                    decoration: const BoxDecoration(
                      shape: BoxShape.circle,
                      gradient: RadialGradient(
                        colors: [Color(0xFFFFD1D1), Color(0x00FFEBEB)],
                      ),
                    ),
                  ),
                ),
              Positioned(
                top: 0,
                left: 0,
                child: SvgPicture.asset(
                  'assets/figma/home-icons/confirmation-$confetti.svg',
                  width: 390,
                  height: 310,
                ),
              ),
              Positioned(
                left: en ? 104 : 154,
                top: 127,
                child: Container(
                  width: 132,
                  height: 132,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: p.dark
                        ? const Color(0xFF0F2A1C)
                        : const Color(0xFFF0FDF4),
                    boxShadow: const [
                      BoxShadow(
                        color: Color(0x1FED0800),
                        offset: Offset(0, 10),
                        blurRadius: 40,
                      ),
                    ],
                  ),
                  child: Container(
                    width: 92,
                    height: 92,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: p.dark
                          ? const Color(0xFF6EE7A0)
                          : const Color(0xFF15803D),
                    ),
                    child: _icon(context, 'success', 44),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _CancelPose extends StatelessWidget {
  const _CancelPose({required this.p, required this.en, this.onCancel});
  final BloomColors p;
  final bool en;
  final VoidCallback? onCancel;
  @override
  Widget build(BuildContext context) => Container(
    width: en ? (p.dark ? 318 : 312) : 255,
    height: 40,
    padding: const EdgeInsets.symmetric(horizontal: 11),
    decoration: BoxDecoration(
      color: p.background,
      borderRadius: BorderRadius.circular(99),
      border: Border.all(color: p.border),
      boxShadow: bbShadow,
    ),
    child: Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      spacing: 4,
      children: [
        Container(
          width: 22,
          height: 22,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: SweepGradient(
              colors: [
                p.dark ? const Color(0xFFF5C46B) : const Color(0xFF92400E),
                p.border,
              ],
              stops: const [.76, .76],
            ),
          ),
          child: Container(
            width: 16,
            height: 16,
            decoration: BoxDecoration(
              color: p.background,
              shape: BoxShape.circle,
            ),
          ),
        ),
        Flexible(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              bbCopy(
                context,
                'يمكنك إلغاء الطلب خلال',
                'You can cancel the order within',
              ),
              style: bbText(12, p.secondary, weight: 700, line: 16),
            ),
          ),
        ),
        Text(
          '0:59',
          textDirection: TextDirection.ltr,
          style: bbText(14, p.text, weight: 700, line: 17),
        ),
        if (onCancel == null)
          Text(
            bbCopy(context, 'إلغاء', 'Cancel'),
            style: bbText(12, p.brandText, weight: 700, line: 16),
          )
        else
          BloomAction(
            label: bbCopy(context, 'إلغاء', 'Cancel'),
            onTap: onCancel,
            child: Align(
              widthFactor: 1,
              alignment: Alignment.center,
              child: Text(
                bbCopy(context, 'إلغاء', 'Cancel'),
                style: bbText(12, p.brandText, weight: 700, line: 16),
              ),
            ),
          ),
      ],
    ),
  );
}

class _StatusCard extends StatelessWidget {
  const _StatusCard({required this.p, required this.en});
  final BloomColors p;
  final bool en;
  @override
  Widget build(BuildContext context) {
    final green = p.dark ? const Color(0xFF6EE7A0) : const Color(0xFF15803D);
    final stages = [
      (bbCopy(context, 'تم الطلب', 'Ordered'), 'done'),
      (bbCopy(context, 'التحضير', 'Preparing'), 'chef'),
      (bbCopy(context, 'في الطريق', 'On the way'), 'bike'),
      (bbCopy(context, 'التوصيل', 'Delivery'), 'stageHome'),
    ];
    return Container(
      height: MediaQuery.sizeOf(context).width < 340 ? 192 : 182,
      padding: EdgeInsets.all(MediaQuery.sizeOf(context).width < 340 ? 12 : 18),
      decoration: BoxDecoration(
        color: p.background,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: p.border),
        boxShadow: bbShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 4,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 4,
                  children: [
                    Row(
                      spacing: 6,
                      children: [
                        Flexible(
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text(
                              bbCopy(context, 'حالة الطلب', 'Order status'),
                              style: bbText(17, p.text, weight: 700, line: 24),
                            ),
                          ),
                        ),
                        Container(
                          height: 22,
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                          decoration: BoxDecoration(
                            color: p.dark
                                ? const Color(0xFF0F2A1C)
                                : const Color(0xFFF0FDF4),
                            borderRadius: BorderRadius.circular(99),
                          ),
                          child: Row(
                            spacing: 5,
                            children: [
                              Container(
                                width: 7,
                                height: 7,
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: green,
                                ),
                              ),
                              Text(
                                bbCopy(context, 'مباشر', 'Live'),
                                style: bbText(12, green, line: 16),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    Text(
                      bbCopy(
                        context,
                        'المطعم يستلم طلبك الآن',
                        'The restaurant is receiving your order',
                      ),
                      style: bbText(12, p.secondary, line: 16),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    bbCopy(context, 'الوصول المتوقع', 'Estimated arrival'),
                    style: bbText(12, p.muted, line: 16),
                  ),
                  Row(
                    spacing: 4,
                    textDirection: en ? TextDirection.ltr : TextDirection.rtl,
                    crossAxisAlignment: CrossAxisAlignment.baseline,
                    textBaseline: TextBaseline.alphabetic,
                    children: [
                      Text(
                        '25 - 35',
                        textDirection: TextDirection.ltr,
                        style: bbText(22, p.brandText, weight: 700, line: 27),
                      ),
                      Text(
                        bbCopy(context, 'دقيقة', 'min'),
                        style: bbText(14, p.brandText, weight: 700, line: 20),
                      ),
                    ],
                  ),
                ],
              ),
            ],
          ),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 13),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(99),
              child: ColoredBox(
                color: p.border,
                child: Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: FractionallySizedBox(
                    widthFactor: .3045,
                    child: SizedBox(
                      height: 6,
                      child: ColoredBox(color: p.brand),
                    ),
                  ),
                ),
              ),
            ),
          ),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              for (final (i, stage) in stages.indexed)
                Column(
                  spacing: 6,
                  children: [
                    Container(
                      width: 40,
                      height: 40,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: i == 0
                            ? p.brand
                            : i == 1
                            ? p.wash
                            : p.background,
                        border: Border.all(color: i < 2 ? p.brand : p.border),
                      ),
                      child: _icon(context, stage.$2, 18),
                    ),
                    Text(
                      stage.$1,
                      style: bbText(12, i < 2 ? p.text : p.muted, line: 16),
                    ),
                  ],
                ),
            ],
          ),
        ],
      ),
    );
  }
}

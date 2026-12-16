import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import 'order_details_screen.dart';

bool _arabicLight(BuildContext context) =>
    !BloomColors.of(context).dark &&
    Directionality.of(context) == TextDirection.rtl;

bool _englishLight(BuildContext context) =>
    !BloomColors.of(context).dark &&
    Directionality.of(context) == TextDirection.ltr;

String _trackingGlyph(BuildContext context, String name) =>
    _englishLight(context)
    ? 'tracking-en-light-${name == 'phone' ? 'call' : name}'
    : detailGlyph(context, name);

/// Local demo board 278:347, 357:5220, 338:4483 and 342:5428. Never resolves location.
class TrackingScreen extends StatelessWidget {
  const TrackingScreen({
    super.key,
    required this.preview,
    this.onDetails,
    this.onHelp,
    this.backToPrevious = false,
    this.backToHome = false,
  });
  final bool preview, backToPrevious, backToHome;
  final WidgetBuilder? onDetails, onHelp;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    final english = Directionality.of(context) == TextDirection.ltr;
    final start = preview ? 0.0 : -30.0;
    final label = bbCopy(context, 'تتبع الطلب', 'Track order');
    final wide = BloomPage.desktop(MediaQuery.sizeOf(context).width);
    final controls = <Widget>[
      Positioned(
        left: 0,
        right: 0,
        top: start,
        height: 520,
        child: const _Map(),
      ),
      if (preview)
        const Positioned(
          left: 0,
          right: 0,
          top: 0,
          child: BloomPreviewStatus(),
        ),
      if (!english)
        Positioned(
          left: 20,
          top: 56 + start,
          child: DetailIcon(
            label: 'رجوع',
            glyph: arLight ? 'cart-back' : detailBack(context),
            ink: p.dark ? null : p.text,
            onTap: () {
              if (backToHome) {
                Navigator.of(context).popUntil((route) => route.isFirst);
              } else {
                _openDetails(context, backToPrevious ? null : onDetails);
              }
            },
          ),
        ),
      PositionedDirectional(
        start: 20,
        top: 56 + start,
        child: DetailIcon(
          label: bbCopy(context, 'مشاركة', 'Share'),
          glyph: _trackingGlyph(context, 'share'),
          ink: p.dark ? null : p.text,
        ),
      ),
      PositionedDirectional(
        start: 20,
        top: 420 + start,
        child: DetailIcon(
          label: bbCopy(context, 'إعادة التوسيط', 'Recenter'),
          glyph: _trackingGlyph(context, 'recenter'),
          ink: p.dark ? null : p.text,
        ),
      ),
      Positioned(
        left: 68,
        right: 68,
        top: 58 + start,
        child: Center(
          child: Container(
            height: 44,
            padding: EdgeInsets.symmetric(
              horizontal: MediaQuery.sizeOf(context).width < 340 ? 6 : 16,
            ),
            decoration: BoxDecoration(
              color: p.background,
              borderRadius: BorderRadius.circular(99),
              boxShadow: bbShadow,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              spacing: 6,
              children: [
                Flexible(
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Semantics(
                      header: true,
                      child: Text(
                        label,
                        style: bbText(17, p.text, weight: 700, line: 24),
                      ),
                    ),
                  ),
                ),
                Text(
                  '#258741',
                  textDirection: TextDirection.ltr,
                  style: bbText(13, p.muted, line: 16),
                ),
              ],
            ),
          ),
        ),
      ),
    ];
    final sheet = _Sheet(onDetails: onDetails, onHelp: onHelp);
    return BloomPage(
      expansive: true,
      child: ScrollConfiguration(
        behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
        child: SingleChildScrollView(
          child: wide
              ? Padding(
                  padding: const EdgeInsets.all(24),
                  child: Row(
                    key: const ValueKey('desktop-tracking-columns'),
                    spacing: 24,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        flex: 6,
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(24),
                          child: SizedBox(
                            height: 520,
                            child: Stack(children: controls),
                          ),
                        ),
                      ),
                      Expanded(flex: 5, child: sheet),
                    ],
                  ),
                )
              : Stack(
                  children: [
                    ...controls,
                    Padding(
                      padding: EdgeInsets.only(top: 465 + start),
                      child: sheet,
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}

void _openDetails(BuildContext context, WidgetBuilder? details) {
  final nav = Navigator.of(context);
  if (details == null) {
    nav.maybePop();
  } else {
    nav.pushReplacement(MaterialPageRoute<void>(builder: details));
  }
}

class _Map extends StatelessWidget {
  const _Map();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final arLight = _arabicLight(context);
    final enLight = _englishLight(context);
    return Semantics(
      image: true,
      label: bbCopy(
        context,
        'خريطة ثابتة للعرض فقط',
        'Static demo map, no live location',
      ),
      child: ColoredBox(
        color: Color(
          p.dark
              ? 0xFF15181E
              : enLight
              ? 0xFFF3F1EE
              : 0xFFEDEBE5,
        ),
        child: enLight
            ? Center(
                child: Image.asset(
                  'assets/figma/home/tracking-en-light-map.png',
                  width: 390,
                  height: 520,
                  fit: BoxFit.contain,
                  excludeFromSemantics: true,
                ),
              )
            : Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 390),
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      Center(
                        child: BloomGlyph(
                          'tracking-${ar ? 'ar' : 'en'}-${arLight ? 'light' : 'dark'}-map',
                          size: 520,
                        ),
                      ),
                      PositionedDirectional(
                        start: 40,
                        top: arLight ? 65 : 66,
                        child: _MapDot(
                          size: 40,
                          fill: p.brand,
                          glyph: 'mapChef',
                        ),
                      ),
                      PositionedDirectional(
                        start: arLight ? null : 87,
                        end: arLight ? 142 : null,
                        top: 287,
                        child: _MapDot(
                          size: p.dark || arLight ? 46 : 40,
                          fill: p.background,
                          glyph: 'rider',
                          rider: true,
                        ),
                      ),
                      Positioned(
                        left: arLight
                            ? 142
                            : ar
                            ? 140
                            : 210,
                        top: 430,
                        child: _MapDot(
                          size: arLight ? 36 : 40,
                          fill: p.text,
                          glyph: 'mapHome',
                        ),
                      ),
                    ],
                  ),
                ),
              ),
      ),
    );
  }
}

class _MapDot extends StatelessWidget {
  const _MapDot({
    required this.size,
    required this.fill,
    required this.glyph,
    this.rider = false,
  });
  final double size;
  final Color fill;
  final String glyph;
  final bool rider;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: fill,
        border: rider && (p.dark || arLight)
            ? Border.all(color: p.brand, width: 3)
            : null,
        boxShadow: rider
            ? [const BoxShadow(color: Color(0x44E33B45), spreadRadius: 11)]
            : null,
      ),
      child: p.dark || arLight
          ? BloomGlyph(
              detailGlyph(context, glyph),
              size: 20,
              color: arLight ? (rider ? p.brandText : Colors.white) : null,
            )
          : null,
    );
  }
}

class _Sheet extends StatelessWidget {
  const _Sheet({this.onDetails, this.onHelp});
  final WidgetBuilder? onDetails, onHelp;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = _arabicLight(context);
    final enLight = _englishLight(context);
    final wash = Color(p.dark ? 0xFF2A1517 : 0xFFFFF1F0);
    final steps = [
      bbCopy(context, 'تم الطلب', 'Ordered'),
      bbCopy(context, 'التحضير', 'Preparing'),
      bbCopy(context, 'في الطريق', 'On the way'),
      bbCopy(context, 'التوصيل', 'Delivery'),
    ];
    return DecoratedBox(
      decoration: BoxDecoration(
        color: p.background,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 10, 20, 30),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Center(
              child: Container(
                width: 44,
                height: 5,
                decoration: BoxDecoration(
                  color: p.border,
                  borderRadius: BorderRadius.circular(99),
                ),
              ),
            ),
            const SizedBox(height: 16),
            Row(
              spacing: 8,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 2,
                    children: [
                      Text(
                        bbCopy(
                          context,
                          'المندوب في الطريق إليك',
                          'Your driver is on the way',
                        ),
                        style: bbText(20, p.text, weight: 700, line: 28),
                      ),
                      if (enLight)
                        SizedBox(
                          height: 16,
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            alignment: Alignment.centerLeft,
                            child: Text(
                              'Picked up your order from the restaurant 4 min ago',
                              maxLines: 1,
                              style: bbText(12, p.secondary, line: 16),
                            ),
                          ),
                        )
                      else
                        Text(
                          bbCopy(
                            context,
                            'وصل المطعم واستلم طلبك قبل 4 دقائق',
                            'Picked up your order from the restaurant 4 min ago',
                          ),
                          style: bbText(12, p.secondary, line: 16),
                        ),
                    ],
                  ),
                ),
                Container(
                  width: 83,
                  height: 56,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: wash,
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        '12-18',
                        textDirection: TextDirection.ltr,
                        style: bbText(20, p.brandText, weight: 700, line: 24),
                      ),
                      Text(
                        bbCopy(context, 'دقيقة', 'min'),
                        style: bbText(12, p.brandText, line: 16),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            ClipRRect(
              borderRadius: BorderRadius.circular(99),
              child: Row(
                children: [
                  Expanded(
                    flex: 65,
                    child: ColoredBox(
                      color: p.brand,
                      child: SizedBox(height: 6),
                    ),
                  ),
                  Expanded(
                    flex: 35,
                    child: ColoredBox(
                      color: p.border,
                      child: SizedBox(height: 6),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                for (int i = 0; i < steps.length; i++)
                  Column(
                    spacing: 4,
                    children: [
                      if (enLight)
                        BloomGlyph(
                          'tracking-en-light-${['ordered', 'preparing', 'on-way', 'delivery'][i]}',
                          size: 34,
                        )
                      else
                        Container(
                          width: 34,
                          height: 34,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: i < 3 ? p.brand : p.border,
                            ),
                            color: i < 2
                                ? p.brand
                                : i == 2
                                ? wash
                                : p.background,
                          ),
                          child: BloomGlyph(
                            detailGlyph(
                              context,
                              ['done', 'done', 'activeBike', 'stageHome'][i],
                            ),
                            size: 17,
                            color: arLight
                                ? (i < 2
                                      ? Colors.white
                                      : i == 2
                                      ? p.brandText
                                      : p.muted)
                                : null,
                          ),
                        ),
                      Text(
                        steps[i],
                        style: bbText(12, i == 3 ? p.muted : p.text, line: 16),
                      ),
                    ],
                  ),
              ],
            ),
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: wash,
                borderRadius: BorderRadius.circular(20),
              ),
              child: Row(
                spacing: 8,
                children: [
                  Container(
                    width: enLight ? 52 : 48,
                    height: enLight ? 52 : 48,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: wash,
                    ),
                    child: Text(
                      bbCopy(context, 'أ', 'A'),
                      style: bbText(24, p.brandText, weight: 700),
                    ),
                  ),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 2,
                      children: [
                        Text(
                          bbCopy(
                            context,
                            'أحمد - مندوب التوصيل',
                            'Ahmad - Delivery driver',
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: bbText(17, p.text, weight: 700, line: 24),
                        ),
                        Row(
                          spacing: 4,
                          children: [
                            BloomGlyph(
                              enLight
                                  ? 'tracking-en-light-star'
                                  : detailGlyph(context, 'driverStar'),
                              size: enLight ? 13 : 12,
                            ),
                            Expanded(
                              child: Text(
                                bbCopy(
                                  context,
                                  '4.9 • دراجة نارية 4-1287',
                                  '4.9 • Motorbike 4-1287',
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: bbText(12, p.secondary, line: 16),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  _DriverAction(
                    label: bbCopy(context, 'دردشة', 'Chat'),
                    glyph: 'chat',
                    color: p.brand,
                    onTap: onHelp == null
                        ? null
                        : () => showBloomPage(context, onHelp!),
                  ),
                  _DriverAction(
                    label: bbCopy(context, 'اتصال', 'Call'),
                    glyph: 'phone',
                    color: wash,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            SizedBox(
              height: 62,
              child: BloomAction(
                radius: 18,
                color: p.background,
                border: p.border,
                onTap: () => _openDetails(context, onDetails),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  child: Row(
                    spacing: 10,
                    children: [
                      BloomGlyph(
                        _trackingGlyph(context, 'receipt'),
                        size: 20,
                        color: arLight ? p.text : null,
                      ),
                      Expanded(
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              bbCopy(context, 'تفاصيل الطلب', 'Order details'),
                              style: bbText(14, p.text, weight: 700, line: 20),
                            ),
                            Text(
                              bbCopy(
                                context,
                                '2 صنف • 52.00 ₪ • بطاقة بنكية',
                                '2 items • ₪52.00 • Bank card',
                              ),
                              style: bbText(12, p.secondary, line: 16),
                            ),
                          ],
                        ),
                      ),
                      BloomGlyph(
                        _trackingGlyph(context, 'chevron'),
                        size: 16,
                        color: arLight ? p.text : null,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DriverAction extends StatelessWidget {
  const _DriverAction({
    required this.label,
    required this.glyph,
    required this.color,
    this.onTap,
  });
  final String label, glyph;
  final Color color;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => SizedBox.square(
    dimension: 44,
    child: BloomAction(
      label: label,
      onTap: onTap,
      color: color,
      radius: _englishLight(context) ? 16 : 99,
      child: Center(
        child: BloomGlyph(
          _trackingGlyph(context, glyph),
          size: 20,
          color: _arabicLight(context)
              ? (glyph == 'chat'
                    ? Colors.white
                    : BloomColors.of(context).brandText)
              : null,
        ),
      ),
    ),
  );
}

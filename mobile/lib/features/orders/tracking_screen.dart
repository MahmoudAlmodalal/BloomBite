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
    ? 'tracking-en-light-$name'
    : detailGlyph(context, name);

/// Local demo board 278:347, 357:5220, 338:4483 and 342:5428. Never resolves location.
class TrackingScreen extends StatelessWidget {
  const TrackingScreen({
    super.key,
    required this.preview,
    this.onDetails,
    this.onHelp,
  });
  final bool preview;
  final WidgetBuilder? onDetails, onHelp;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final wide = BloomPage.desktop(MediaQuery.sizeOf(context).width);
    final map = ClipRRect(
      borderRadius: BorderRadius.circular(24),
      child: SizedBox(
        height: wide ? 500 : 275,
        width: double.infinity,
        child: ColoredBox(
          color: p.dark ? const Color(0xFF15181E) : const Color(0xFFF3F1EE),
          child: const FittedBox(
            fit: BoxFit.contain,
            child: SizedBox(width: 390, height: 520, child: _Map()),
          ),
        ),
      ),
    );
    final status = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 6,
      children: [
        Text(
          '#258741',
          textDirection: TextDirection.ltr,
          textAlign: Directionality.of(context) == TextDirection.rtl
              ? TextAlign.right
              : TextAlign.left,
          style: bbText(13, p.brandText, weight: 700, line: 18),
        ),
        Text(
          bbCopy(
            context,
            'خريطة ثابتة ومراحل توصيل للعرض فقط. لا يوجد تتبع مباشر أو موعد وصول.',
            'A static map and sample delivery steps. No live location or arrival estimate.',
          ),
          style: bbText(14, p.secondary, line: 21),
        ),
      ],
    );
    final sheet = _Sheet(onDetails: onDetails, onHelp: onHelp);
    return BloomPage(
      expansive: true,
      child: Column(
        children: [
          BloomPageTitle(
            title: bbCopy(context, 'معاينة التتبع', 'Tracking preview'),
            preview: preview,
            backGlyph: detailBack(context),
            reserveBackSpace: true,
            flipBack: Directionality.of(context) == TextDirection.rtl,
          ),
          Expanded(
            child: SingleChildScrollView(
              padding: EdgeInsets.fromLTRB(
                wide ? 24 : 16,
                10,
                wide ? 24 : 16,
                24,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: 14,
                children: [
                  status,
                  if (wide)
                    Row(
                      key: const ValueKey('desktop-tracking-columns'),
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 20,
                      children: [
                        Expanded(flex: 6, child: map),
                        Expanded(flex: 5, child: sheet),
                      ],
                    )
                  else ...[
                    map,
                    sheet,
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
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
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: p.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Semantics(
              header: true,
              child: Text(
                bbCopy(
                  context,
                  'مراحل التوصيل في المثال',
                  'Sample delivery steps',
                ),
                style: bbText(17, p.text, weight: 700, line: 24),
              ),
            ),
            const SizedBox(height: 14),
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
            if (onHelp != null) ...[
              const SizedBox(height: 16),
              _TrackingHelpAction(onTap: () => showBloomPage(context, onHelp!)),
            ],
            if (onDetails != null) const SizedBox(height: 12),
            if (onDetails != null)
              SizedBox(
                height: 62,
                child: BloomAction(
                  label: bbCopy(context, 'تفاصيل الطلب', 'Order details'),
                  semanticContainer: true,
                  radius: 18,
                  color: p.background,
                  border: p.border,
                  onTap: () => showBloomPage(context, onDetails!),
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
                                bbCopy(
                                  context,
                                  'تفاصيل الطلب',
                                  'Order details',
                                ),
                                style: bbText(
                                  14,
                                  p.text,
                                  weight: 700,
                                  line: 20,
                                ),
                              ),
                              Text(
                                bbCopy(
                                  context,
                                  'بيانات الطلب التجريبي',
                                  'Sample order #258741',
                                ),
                                style: bbText(12, p.secondary, line: 16),
                              ),
                            ],
                          ),
                        ),
                        Icon(Icons.chevron_right, size: 18, color: p.secondary),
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

class _TrackingHelpAction extends StatelessWidget {
  const _TrackingHelpAction({required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final label = bbCopy(context, 'مساعدة تجريبية', 'Demo help');
    return SizedBox(
      height: 46,
      child: BloomAction(
        label: label,
        semanticContainer: true,
        onTap: onTap,
        color: p.wash,
        radius: 14,
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          spacing: 8,
          children: [
            Icon(Icons.help_outline, size: 20, color: p.brandText),
            Text(label, style: bbText(14, p.brandText, weight: 700)),
          ],
        ),
      ),
    );
  }
}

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
            child: SizedBox(width: 390, height: 460, child: _Map()),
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

// The map is an illustration, not a map service. It uses the same geography
// in both reading directions; the pins are positioned on the route vertices.
const _sampleRoute = [
  Offset(87, 91),
  Offset(147, 91),
  Offset(147, 224),
  Offset(221, 224),
  Offset(221, 346),
  Offset(301, 346),
  Offset(301, 409),
];
const _riderIndex = 3;

class _Map extends StatelessWidget {
  const _Map();

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Semantics(
      image: true,
      label: bbCopy(
        context,
        'خريطة ثابتة للعرض فقط',
        'Static demo map, no live location',
      ),
      child: CustomPaint(
        key: const ValueKey('tracking-map-canvas'),
        painter: _MapArtwork(p.dark, p.brand),
        child: Stack(
          fit: StackFit.expand,
          children: [
            _mapPin(
              id: 'restaurant',
              center: _sampleRoute.first,
              icon: Icons.storefront_outlined,
              fill: p.brand,
              ink: Colors.white,
            ),
            _mapPin(
              id: 'rider',
              center: _sampleRoute[_riderIndex],
              icon: Icons.delivery_dining_outlined,
              fill: p.card,
              ink: p.brandText,
              border: p.brand,
            ),
            _mapPin(
              id: 'destination',
              center: _sampleRoute.last,
              icon: Icons.home_outlined,
              fill: p.text,
              ink: p.background,
            ),
          ],
        ),
      ),
    );
  }

  Widget _mapPin({
    required String id,
    required Offset center,
    required IconData icon,
    required Color fill,
    required Color ink,
    Color? border,
  }) {
    final size = border == null ? 38.0 : 46.0;
    return Positioned(
      left: center.dx - size / 2,
      top: center.dy - size / 2,
      child: DecoratedBox(
        key: ValueKey('tracking-pin-$id'),
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: fill,
          border: border == null ? null : Border.all(color: border, width: 3),
          boxShadow: [
            BoxShadow(
              color: const Color(0x26111827),
              blurRadius: 8,
              offset: const Offset(0, 3),
            ),
          ],
        ),
        child: SizedBox.square(
          dimension: size,
          child: Icon(icon, color: ink, size: 23),
        ),
      ),
    );
  }
}

class _MapArtwork extends CustomPainter {
  const _MapArtwork(this.dark, this.accent);
  final bool dark;
  final Color accent;

  @override
  void paint(Canvas canvas, Size size) {
    final ground = Paint()..color = Color(dark ? 0xFF15181E : 0xFFF5F3EF);
    canvas.drawRect(Offset.zero & size, ground);
    final block = Paint()..color = Color(dark ? 0xFF242831 : 0xFFE2DED5);
    const blocks = [
      Rect.fromLTRB(11, 10, 129, 75),
      Rect.fromLTRB(165, 10, 264, 75),
      Rect.fromLTRB(280, 10, 379, 75),
      Rect.fromLTRB(11, 108, 74, 209),
      Rect.fromLTRB(89, 108, 129, 209),
      Rect.fromLTRB(165, 108, 265, 209),
      Rect.fromLTRB(281, 108, 379, 209),
      Rect.fromLTRB(11, 239, 126, 330),
      Rect.fromLTRB(142, 239, 204, 330),
      Rect.fromLTRB(238, 239, 287, 330),
      Rect.fromLTRB(315, 239, 379, 330),
      Rect.fromLTRB(11, 362, 126, 450),
      Rect.fromLTRB(142, 362, 204, 450),
      Rect.fromLTRB(238, 362, 283, 450),
      Rect.fromLTRB(317, 362, 379, 395),
      Rect.fromLTRB(317, 421, 379, 450),
    ];
    for (final rect in blocks) {
      canvas.drawRRect(
        RRect.fromRectAndRadius(rect, const Radius.circular(10)),
        block,
      );
    }
    final green = Paint()..color = Color(dark ? 0xFF253A31 : 0xFFD3E6D2);
    for (final rect in [
      const Rect.fromLTRB(24, 257, 101, 296),
      const Rect.fromLTRB(184, 125, 246, 175),
    ]) {
      canvas.drawRRect(
        RRect.fromRectAndRadius(rect, const Radius.circular(7)),
        green,
      );
    }
    final route = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 7
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    // Paint the complete route first. The bright segment and the remainder
    // meet under the rider marker rather than using unrelated coordinates.
    route.color = Color(dark ? 0xFFB85A54 : 0xFFC8504A);
    canvas.drawPath(_routeTo(_sampleRoute.length - 1), route);
    route.color = accent;
    canvas.drawPath(_routeTo(_riderIndex), route);
  }

  Path _routeTo(int index) =>
      Path()..addPolygon(_sampleRoute.take(index + 1).toList(), false);

  @override
  bool shouldRepaint(_MapArtwork oldDelegate) =>
      oldDelegate.dark != dark || oldDelegate.accent != accent;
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

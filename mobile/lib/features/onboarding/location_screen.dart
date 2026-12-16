import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import 'onboarding.dart';

/// These Figma boards route only to local samples. They do not access location.
class WelcomeLocation extends StatelessWidget {
  const WelcomeLocation({
    super.key,
    required this.addresses,
    this.signIn,
    this.outside = false,
    this.location,
    this.preview = true,
  });
  final bool outside, preview;
  final WidgetBuilder addresses;
  final WidgetBuilder? signIn, location;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final arLight = ar && !p.dark;
    final title = outside
        ? bbCopy(context, 'لسا ما وصلنا لمنطقتك', "We're not in your area yet")
        : bbCopy(context, 'وين بدك نوصّلك؟', 'Where should we deliver?');
    final body = outside
        ? bbCopy(
            context,
            'نعمل على توسيع التغطية قريبًا. جرّب عنوانًا آخر أو خلّينا نبلغك أول ما نوصل.',
            "We're expanding our coverage soon. Try another address or let us notify you when we arrive.",
          )
        : bbCopy(
            context,
            'اسمح بالوصول لموقعك عشان نعرض لك المطاعم القريبة ووقت التوصيل الدقيق.',
            'Allow location access so we can show nearby restaurants and accurate delivery times.',
          );
    final button = outside
        ? bbCopy(context, 'عرض عناوين تجريبية', 'View sample addresses')
        : bbCopy(context, 'استخدم موقعي الحالي', 'Use my current location');
    return WelcomeFrame(
      desktopHero: true,
      color: p.background,
      child: Stack(
        children: [
          PositionedDirectional(
            start: -70,
            top: -130,
            width: 260,
            height: 260,
            child: DecoratedBox(
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: p.wash,
                boxShadow: [
                  BoxShadow(color: p.wash, blurRadius: 26, spreadRadius: 12),
                ],
              ),
            ),
          ),
          if (outside || arLight)
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              height: 110,
              child: ColoredBox(color: p.background),
            ),
          if (preview && arLight) ...[
            const WelcomeClock(color: Color(0xff111827)),
            Positioned(
              top: 19,
              right: 24,
              child: BloomGlyph('signal', size: 66, color: p.text),
            ),
          ] else if (preview && (p.dark || outside)) ...[
            PositionedDirectional(
              top: 16,
              start: 28,
              child: Text(
                '9:41',
                textDirection: TextDirection.ltr,
                style: bbText(15, p.text, weight: 700, line: 18),
              ),
            ),
            if (p.dark)
              PositionedDirectional(
                top: 19,
                end: 24,
                child: BloomGlyph('signal', size: 66, color: p.text),
              ),
          ] else if (preview)
            WelcomeClock(color: p.text),
          if (outside) ...[
            Positioned(
              top: 66,
              left: 85,
              right: 85,
              child: Text(
                bbCopy(context, 'الموقع', 'Location'),
                textAlign: TextAlign.center,
                style: bbText(20, p.text, weight: 700, line: 28),
              ),
            ),
            PositionedDirectional(
              top: 55,
              start: 23,
              width: 44,
              height: 44,
              child: BloomAction(
                color: p.background,
                radius: 16,
                shadow: p.dark ? const [] : bbShadow,
                label: bbCopy(context, 'رجوع', 'Back'),
                onTap: arLight && location == null
                    ? null
                    : () {
                        final screen = location;
                        if (screen == null) {
                          Navigator.of(context).maybePop();
                        } else {
                          Navigator.of(context).pushReplacement(
                            MaterialPageRoute<void>(builder: screen),
                          );
                        }
                      },
                child: Center(
                  child: BloomGlyph(
                    'onboarding-ar-dark-back',
                    size: 20,
                    flip: ar,
                    color: p.text,
                  ),
                ),
              ),
            ),
          ],
          Positioned(
            top: 237.5,
            left: 100,
            width: 190,
            height: 190,
            child: _LocationArtwork(outside: outside, arabic: ar),
          ),
          Positioned(
            top: 465.5,
            left: 30,
            right: 30,
            child: Semantics(
              header: true,
              child: Text(
                title,
                textAlign: TextAlign.center,
                style: bbText(24, p.text, weight: 800, line: 32),
              ),
            ),
          ),
          Positioned(
            top: 513.5,
            left: 35,
            right: 35,
            child: Text(
              body,
              textAlign: TextAlign.center,
              style: bbText(14, p.secondary, line: 20),
            ),
          ),
          Positioned(
            top: 569.5,
            left: 75,
            right: 75,
            height: 52,
            child: BloomAction(
              onTap: outside ? null : () => showBloomPage(context, addresses),
              child: Center(
                child: Text(
                  outside
                      ? bbCopy(
                          context,
                          'أعلمني عند التوفر',
                          'Notify me when available',
                        )
                      : bbCopy(
                          context,
                          'عرض عناوين تجريبية',
                          'View sample addresses',
                        ),
                  style: bbText(16, p.brand, weight: 700, line: 22),
                ),
              ),
            ),
          ),
          Positioned(
            bottom: 0,
            left: 0,
            right: 0,
            height: 96,
            child: p.dark
                ? const DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        stops: [0, .3],
                        colors: [Color(0x00ffffff), Colors.white],
                      ),
                    ),
                  )
                : const ColoredBox(color: Colors.white),
          ),
          Positioned(
            bottom: 30,
            left: 20,
            right: 20,
            height: 54,
            child: BloomAction(
              color: p.brand,
              radius: p.dark ? 20 : 18,
              shadow: bbBrandShadow,
              onTap: outside
                  ? () => showBloomPage(context, addresses)
                  : signIn == null
                  ? null
                  : () => showBloomPage(context, signIn!),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(
                    button,
                    style: bbText(16, Colors.white, weight: 700, line: 22),
                  ),
                  if (!outside) ...[
                    const SizedBox(width: 8),
                    BloomGlyph(
                      'onboarding-ar-dark-pinAction',
                      size: 20,
                      color: p.dark ? p.border : Colors.white,
                    ),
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

class _LocationArtwork extends StatelessWidget {
  const _LocationArtwork({required this.outside, required this.arabic});
  final bool outside, arabic;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final dots = arabic
        ? const [
            (22.0, 40.0, 10.0),
            (160.0, 58.0, 8.0),
            (150.0, 150.0, 12.0),
            (30.0, 150.0, 7.0),
          ]
        : const [
            (158.0, 40.0, 10.0),
            (22.0, 58.0, 8.0),
            (28.0, 150.0, 12.0),
            (153.0, 150.0, 7.0),
          ];
    return ExcludeSemantics(
      child: Stack(
        alignment: Alignment.center,
        children: [
          Container(
            decoration: BoxDecoration(
              color: p.wash.withValues(alpha: .5),
              shape: BoxShape.circle,
            ),
          ),
          Container(
            width: 140,
            height: 140,
            decoration: BoxDecoration(color: p.wash, shape: BoxShape.circle),
          ),
          Container(
            width: 84,
            height: 84,
            decoration: BoxDecoration(
              color: p.background,
              shape: BoxShape.circle,
              boxShadow: const [
                BoxShadow(
                  color: Color(0x2eed0800),
                  blurRadius: 24,
                  offset: Offset(0, 10),
                ),
              ],
            ),
            child: Center(
              child: BloomGlyph(
                'onboarding-${arabic ? 'ar-dark' : 'en'}-${outside ? 'map' : 'pin'}',
                size: 42,
                color: p.brand,
              ),
            ),
          ),
          for (final (x, y, d) in dots)
            Positioned(
              left: x,
              top: y,
              width: d,
              height: d,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: p.brand.withValues(alpha: .35),
                  shape: BoxShape.circle,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

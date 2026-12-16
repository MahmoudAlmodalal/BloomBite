import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';

const _art = 'assets/figma/onboarding';

/// Figma's 390 × 844 presentation, scaled down for smaller viewports.
class WelcomeFrame extends StatelessWidget {
  const WelcomeFrame({
    super.key,
    required this.color,
    required this.child,
    this.desktopHero = false,
  });
  final Color color;
  final Widget child;
  final bool desktopHero;

  @override
  Widget build(BuildContext context) {
    final board = FittedBox(
      fit: BoxFit.scaleDown,
      child: SizedBox(width: 390, height: 844, child: child),
    );
    final p = BloomColors.of(context);
    final wide =
        desktopHero && BloomPage.desktop(MediaQuery.sizeOf(context).width);
    return Scaffold(
      backgroundColor: color,
      body: SafeArea(
        child: !wide
            ? Center(child: board)
            : Center(
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    maxWidth: BloomPage.measure(
                      MediaQuery.sizeOf(context).width,
                      expansive: true,
                    ),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Row(
                      children: [
                        Expanded(
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(32),
                            child: Stack(
                              fit: StackFit.expand,
                              children: [
                                Image.asset(
                                  'assets/figma/home/restaurant-wings.jpg',
                                  fit: BoxFit.cover,
                                  excludeFromSemantics: true,
                                ),
                                const DecoratedBox(
                                  decoration: BoxDecoration(
                                    gradient: LinearGradient(
                                      begin: Alignment.topCenter,
                                      end: Alignment.bottomCenter,
                                      colors: [
                                        Color(0x10160D0A),
                                        Color(0xD9160D0A),
                                      ],
                                      stops: [.2, 1],
                                    ),
                                  ),
                                ),
                                Align(
                                  alignment: AlignmentDirectional.bottomStart,
                                  child: Padding(
                                    padding: const EdgeInsets.all(40),
                                    child: Text(
                                      'BloomBite',
                                      style: bbText(
                                        44,
                                        Colors.white,
                                        weight: 800,
                                        line: 52,
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(width: 40),
                        SizedBox(
                          width: 448,
                          child: Center(
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                border: Border.all(color: p.border),
                                borderRadius: BorderRadius.circular(32),
                              ),
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(32),
                                child: board,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
      ),
    );
  }
}

class WelcomeClock extends StatelessWidget {
  const WelcomeClock({super.key, required this.color});
  final Color color;

  @override
  Widget build(BuildContext context) => PositionedDirectional(
    top: 14,
    end: 22,
    height: 25,
    child: Center(
      child: Text(
        '9:41',
        textDirection: TextDirection.ltr,
        style: bbText(14, color, weight: 700, line: 20),
      ),
    ),
  );
}

class WelcomeIndicator extends StatelessWidget {
  const WelcomeIndicator({super.key, required this.color});
  final Color color;

  @override
  Widget build(BuildContext context) => Positioned(
    bottom: 9,
    left: 129,
    width: 132,
    height: 5,
    child: DecoratedBox(
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(99),
      ),
    ),
  );
}

class WelcomeSplash extends StatefulWidget {
  const WelcomeSplash({
    super.key,
    this.next,
    this.englishLogout = false,
    this.arabicLight = false,
    this.preview = true,
  });
  final WidgetBuilder? next;
  final bool arabicLight, preview, englishLogout;

  @override
  State<WelcomeSplash> createState() => _WelcomeSplashState();
}

class _WelcomeSplashState extends State<WelcomeSplash> {
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    final next = widget.next;
    // Only the Arabic Light splash (146:568) has a timed advance in the
    // source; the English and Dark splashes stay until their own demo route.
    if (next == null || !widget.arabicLight) return;
    _timer = Timer(const Duration(milliseconds: 800), () {
      if (mounted && ModalRoute.of(context)?.isCurrent == true) {
        Navigator.of(context).pushReplacement(
          PageRouteBuilder<void>(
            pageBuilder: (context, _, _) => next(context),
            transitionDuration: const Duration(milliseconds: 350),
            transitionsBuilder: (_, animation, _, child) => FadeTransition(
              opacity: animation.drive(CurveTween(curve: Curves.easeOut)),
              child: child,
            ),
          ),
        );
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final tagline = Text(
      bbCopy(context, 'أكلك المفضل… بضغطة', 'Your favorite food… in one tap'),
      textAlign: TextAlign.center,
      style: bbText(16, p.secondary, weight: 700, line: 27),
    );
    return WelcomeFrame(
      color: Colors.white,
      child: Stack(
        children: [
          if (widget.preview) const WelcomeClock(color: Colors.black),
          Positioned(
            top: 308,
            left: 33,
            width: 324,
            height: 228,
            child: Image.asset(
              '$_art/splash-logo.png',
              fit: BoxFit.contain,
              semanticLabel: 'BloomBite',
            ),
          ),
          if (p.dark || widget.arabicLight || widget.englishLogout)
            Positioned(
              top: widget.englishLogout ? 319 : 326,
              left: ar ? 158 : 186,
              child: Opacity(
                opacity: .6,
                child: Row(
                  children: [
                    for (var i = 0; i < 3; i++) ...[
                      if (i > 0) const SizedBox(width: 2),
                      const SizedBox(
                        width: 14,
                        height: 34,
                        child: BloomGlyph('onboarding-ar-dark-steam', size: 34),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          Positioned(
            top: 496,
            left: ar && !widget.arabicLight ? 123.5 : 88.5,
            width: ar && !widget.arabicLight ? 143 : 213,
            child: ar
                ? tagline
                : FittedBox(fit: BoxFit.scaleDown, child: tagline),
          ),
          Positioned(
            top: 740,
            left: ar ? 165 : 189,
            child: Semantics(
              label: bbCopy(context, 'جارٍ التحميل', 'Loading'),
              child: Row(
                textDirection: TextDirection.ltr,
                children: [
                  for (var i = 0; i < 3; i++) ...[
                    if (i > 0) const SizedBox(width: 6),
                    Transform.translate(
                      offset: Offset(0, widget.englishLogout ? -3.5 * i : 0),
                      child: Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          color: p.brand,
                          shape: BoxShape.circle,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (widget.preview && !p.dark && !widget.englishLogout)
            const WelcomeIndicator(color: Colors.black),
        ],
      ),
    );
  }
}

enum WelcomeStep {
  restaurants(
    'restaurants.jpg',
    'مطاعمك بمكان واحد',
    'All your restaurants in one place',
    'اكتشف مجموعة متنوعة من المطاعم والأطباق المميزة، واستمتع بتجربة نكهات جديدة تناسب ذوقك وتلبي كل اللي بتشتهيه.',
    'Discover a wide range of restaurants and signature dishes, and enjoy new flavors that suit your taste and satisfy every craving.',
  ),
  customize(
    'customize.jpg',
    'وجبتك المفضلة على كيفك',
    'Your meal, your way',
    'اختار وجبتك المفضلة، وخصّص مكوناتها وإضافاتها حسب رغبتك، واطلبها بخطوات بسيطة وسهلة لتستمتع بكل لقمة.',
    'Pick your favorite meal, customize its ingredients and add-ons, and order in a few simple steps to enjoy every bite.',
  ),
  delivery(
    'delivery.jpg',
    'طعم يوصلك وأنت مرتاح',
    'Delicious food, delivered with ease',
    'استمتع بوجبتك المفضلة دون عناء، وتابع حالة طلبك لحظة بلحظة من وقت التحضير حتى وصوله لباب بيتك بكل سهولة وراحة.',
    'Enjoy your favorite meal effortlessly and follow your order live, from preparation until it reaches your door.',
  );

  const WelcomeStep(
    this.image,
    this.arTitle,
    this.enTitle,
    this.arText,
    this.enText,
  );
  final String image, arTitle, enTitle, arText, enText;
}

class WelcomeSlide extends StatelessWidget {
  const WelcomeSlide({
    super.key,
    required this.step,
    this.onNext,
    this.onSkip,
    this.preview = true,
  });
  final WelcomeStep step;
  final WidgetBuilder? onNext, onSkip;
  final bool preview;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final first = step == WelcomeStep.restaurants;
    final last = step == WelcomeStep.delivery;
    final arLight = !p.dark && Directionality.of(context) == TextDirection.rtl;
    final centered = p.dark || arLight;
    final panel = last && p.dark ? p.background : p.card;
    // Crops from the Light Arabic boards; the original image fills are shared.
    final (artLeft, artTop, artHeight) = switch (step) {
      WelcomeStep.restaurants => (-55.5, -2.3, 625.0),
      WelcomeStep.customize => (-50.3, -13.0, 612.0),
      WelcomeStep.delivery => (-19.5, -28.7, 641.0),
    };
    return WelcomeFrame(
      color: last ? Colors.black : const Color(0xff131311),
      child: Stack(
        children: [
          Positioned(
            top: arLight ? artTop : 0,
            left: arLight
                ? artLeft
                : !first
                ? (last && Directionality.of(context) == TextDirection.ltr
                      ? -9
                      : -10)
                : 0,
            right: arLight
                ? artLeft
                : !first
                ? (last && Directionality.of(context) == TextDirection.rtl
                      ? -9
                      : -10)
                : 0,
            height: arLight
                ? artHeight
                : first
                ? 620
                : last
                ? 584
                : 586,
            child: Stack(
              fit: StackFit.expand,
              children: [
                Image.asset(
                  '$_art/${step.image}',
                  fit: arLight ? BoxFit.fill : BoxFit.cover,
                  excludeFromSemantics: true,
                ),
                if (first)
                  DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        stops: p.dark
                            ? const [0, .5, 1]
                            : arLight
                            ? const [0, .48, 1]
                            : null,
                        colors: p.dark
                            ? const [
                                Color(0x1f000000),
                                Color(0x0d000000),
                                Color(0xff0a0a09),
                              ]
                            : arLight
                            ? const [
                                Color(0x1f000000),
                                Color(0x0d000000),
                                Color(0xdb000000),
                              ]
                            : const [Color(0x1f000000), Color(0x42000000)],
                      ),
                    ),
                  ),
              ],
            ),
          ),
          if (preview) const WelcomeClock(color: Colors.white),
          Positioned(
            top: 55,
            left: 16,
            right: 16,
            height: 4,
            child: _WelcomeProgress(step: step),
          ),
          PositionedDirectional(
            top: 73,
            start: 16,
            width: 70,
            height: 38,
            child: BloomAction(
              color: p.dark
                  ? panel
                  : arLight
                  ? Colors.white.withValues(alpha: .10)
                  : Colors.transparent,
              radius: 19,
              onTap: onSkip == null
                  ? null
                  : () => showBloomPage(context, onSkip!),
              child: Center(
                child: Text(
                  bbCopy(context, 'تخطي', 'Skip'),
                  style: bbText(14, Colors.white, weight: 700, line: 20),
                ),
              ),
            ),
          ),
          Positioned(
            top: 538,
            left: 0,
            right: 0,
            bottom: 0,
            child: Container(
              padding: EdgeInsets.fromLTRB(
                arLight ? 16 : 20,
                52,
                arLight ? 16 : 20,
                0,
              ),
              decoration: BoxDecoration(
                color: panel,
                borderRadius: const BorderRadius.vertical(
                  top: Radius.circular(27),
                ),
              ),
              child: Column(
                crossAxisAlignment: centered
                    ? CrossAxisAlignment.center
                    : CrossAxisAlignment.start,
                children: [
                  Semantics(
                    header: true,
                    child: Text(
                      bbCopy(context, step.arTitle, step.enTitle),
                      textAlign: centered ? TextAlign.center : TextAlign.start,
                      style: bbText(
                        28,
                        p.dark ? p.text : const Color(0xff050404),
                        weight: 700,
                        line: 44,
                      ),
                    ),
                  ),
                  SizedBox(height: first ? 6 : 16),
                  Text(
                    bbCopy(context, step.arText, step.enText),
                    textAlign: centered ? TextAlign.center : TextAlign.start,
                    style: bbText(
                      15,
                      p.dark
                          ? p.text
                          : arLight
                          ? const Color(0xff525252)
                          : Colors.black,
                      line: 21,
                    ),
                  ),
                ],
              ),
            ),
          ),
          Positioned(
            left: 16,
            right: 16,
            bottom: 39,
            height: 54,
            child: BloomAction(
              color: p.brand,
              radius: centered ? 27 : 18,
              shadow: centered ? const [] : bbBrandShadow,
              onTap: onNext == null
                  ? null
                  : () => showBloomPage(context, onNext!),
              child: Center(
                child: Text(
                  last
                      ? bbCopy(context, 'يلا نبدأ', "Let's start")
                      : bbCopy(context, 'التالي', 'Next'),
                  style: bbText(16, Colors.white, weight: 700, line: 23),
                ),
              ),
            ),
          ),
          if (preview && !arLight)
            WelcomeIndicator(color: p.dark ? Colors.white : Colors.black),
        ],
      ),
    );
  }
}

class _WelcomeProgress extends StatelessWidget {
  const _WelcomeProgress({required this.step});
  final WelcomeStep step;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = !p.dark && Directionality.of(context) == TextDirection.rtl;
    return Semantics(
      label: bbCopy(
        context,
        'الخطوة ${step.index + 1} من ٣',
        'Onboarding step ${step.index + 1} of 3',
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var i = 0; i < 3; i++) ...[
            if (i > 0) const SizedBox(width: 5),
            Expanded(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: arLight && step == WelcomeStep.delivery && i == 1
                      ? Colors.black
                      : (p.dark || step == WelcomeStep.delivery)
                      ? (i <= step.index ? p.brand : const Color(0xffd1d5db))
                      : i == step.index
                      ? p.brand
                      : step == WelcomeStep.customize && i == 0
                      ? Colors.black
                      : const Color(0xffd1d5db),
                  borderRadius: BorderRadius.circular(99),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

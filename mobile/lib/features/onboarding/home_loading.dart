import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../home/home_header.dart';
import 'onboarding.dart';

/// Home Loading frames (357:1529, 342:2246, 338:1583, 338:704).
class WelcomeHomeLoading extends StatefulWidget {
  const WelcomeHomeLoading({
    super.key,
    this.preview = true,
    this.routeToHome = true,
    this.offlinePage,
  });
  final bool preview, routeToHome;
  final WidgetBuilder? offlinePage;

  @override
  State<WelcomeHomeLoading> createState() => _WelcomeHomeLoadingState();
}

class _WelcomeHomeLoadingState extends State<WelcomeHomeLoading> {
  // English left, top, width, height and source corner radius. Arabic mirrors x.
  static const _blocks = <(double, double, double, double, double)>[
    (322, 60, 48, 48, 16),
    (20, 62, 148, 14, 7),
    (20, 86, 108, 12, 6),
    (308, 124, 62, 54, 18),
    (20, 124, 276, 54, 27),
    (17, 196, 356, 250, 26),
    (20, 468, 100, 20, 10),
    (280, 470, 90, 14, 7),
    (309, 505, 64, 92, 20),
    (236, 505, 64, 92, 20),
    (163, 505, 64, 92, 20),
    (90, 505, 64, 92, 20),
    (17, 505, 64, 92, 20),
    (20, 620, 120, 20, 10),
    (201, 656, 172, 150, 22),
    (17, 656, 172, 150, 22),
  ];
  // The Arabic Light board (338:704) has a static highlight, not an animation.
  static const _arabicLightFill = LinearGradient(
    colors: [Color(0xfff8f8f9), Color(0xfffdfdfd), Color(0xfff8f8f9)],
  );
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    if (!widget.routeToHome) return;
    _timer = Timer(const Duration(milliseconds: 1600), () {
      if (mounted && ModalRoute.of(context)?.isCurrent == true) {
        Navigator.of(context).popUntil((route) => route.isFirst);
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
    final arLight = ar && !p.dark;
    final offlinePage = widget.offlinePage;
    return WelcomeFrame(
      color: p.background,
      child: Semantics(
        label: bbCopy(context, 'جارٍ تحميل الصفحة الرئيسية', 'Home loading'),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: offlinePage == null
              ? null
              : () {
                  if (ModalRoute.of(context)?.isCurrent == true) {
                    showBloomPage(context, offlinePage);
                  }
                },
          child: Stack(
            children: [
              if (p.dark) ...[
                Positioned(
                  top: 16,
                  left: 28,
                  child: Text(
                    '9:41',
                    textDirection: TextDirection.ltr,
                    style: bbText(15, p.text, weight: 700, line: 18),
                  ),
                ),
                Positioned(
                  top: 19,
                  right: 24,
                  child: BloomGlyph('signal', size: 66, color: p.text),
                ),
              ] else if (arLight && widget.preview)
                const Positioned(
                  top: 0,
                  left: 0,
                  right: 0,
                  child: BloomPreviewStatus(),
                )
              else if (!arLight)
                WelcomeClock(color: p.text),
              for (final (x, y, w, h, r) in _blocks)
                Positioned(
                  top: y,
                  left: ar ? 390 - x - w : x,
                  width: w,
                  height: h,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: p.dark || arLight ? null : const Color(0xfff3f4f6),
                      gradient: p.dark
                          ? const LinearGradient(
                              colors: [
                                Color(0xff24262e),
                                Color(0xff333640),
                                Color(0xff24262e),
                              ],
                            )
                          : arLight
                          ? _arabicLightFill
                          : null,
                      borderRadius: BorderRadius.circular(
                        p.dark || arLight ? r : 12,
                      ),
                    ),
                  ),
                ),
              if (p.dark || arLight)
                Positioned(
                  bottom: 0,
                  left: 0,
                  right: 0,
                  child: BloomNav(preview: widget.preview, count: 2),
                ),
              if (!p.dark && !arLight)
                Positioned(
                  bottom: 36,
                  left: 16,
                  right: 16,
                  height: 68,
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 9),
                    decoration: BoxDecoration(
                      color: p.background,
                      borderRadius: BorderRadius.circular(24),
                      boxShadow: bbShadow,
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        for (final (index, label) in const [
                          'Home',
                          'Cart',
                          'Orders',
                          'Account',
                        ].indexed)
                          SizedBox(
                            width: index == 0 ? 101 : 68,
                            height: 46,
                            child: index == 0
                                ? Container(
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      color: p.brand,
                                      borderRadius: BorderRadius.circular(22),
                                    ),
                                    child: Text(
                                      label,
                                      style: bbText(
                                        14,
                                        Colors.white,
                                        weight: 700,
                                      ),
                                    ),
                                  )
                                : Text(
                                    label,
                                    textAlign: TextAlign.center,
                                    style: bbText(12, p.muted),
                                  ),
                          ),
                      ],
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

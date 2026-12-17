import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import 'bloom_design.dart';

/// Compact boards retain the Figma frame. Larger canvases reflow at 600 and
/// 1024 logical pixels; rich pages can use the full desktop content measure.
class BloomPage extends StatelessWidget {
  const BloomPage({super.key, required this.child, this.expansive = false});
  final Widget child;
  final bool expansive;

  static bool tablet(double width) => width >= 600;
  static bool desktop(double width) => width >= 1024;
  static double measure(double width, {required bool expansive}) {
    if (!tablet(width)) return 480;
    if (!expansive) return 800;
    return math.min(width - (desktop(width) ? 80 : 32), 2080);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: BloomColors.of(context).background,
    body: SafeArea(
      child: LayoutBuilder(
        builder: (context, constraints) => Center(
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: measure(constraints.maxWidth, expansive: expansive),
            ),
            child: SizedBox.expand(child: child),
          ),
        ),
      ),
    ),
  );
}

/// Subtle pink spill directly below the header on Light V4 boards.
class BloomLightTopWash extends StatelessWidget {
  const BloomLightTopWash({
    super.key,
    required this.child,
    this.atStart = false,
  });
  final Widget child;
  final bool atStart;

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(
      gradient: RadialGradient(
        center: atStart
            ? const AlignmentDirectional(-.73, -1.13)
            : const Alignment(-.73, -1.13),
        radius: .45,
        colors: const [Color(0xFFFFEAEA), Color(0x00FFFFFF)],
      ),
    ),
    child: child,
  );
}

class BloomPageTitle extends StatelessWidget {
  const BloomPageTitle({
    super.key,
    required this.title,
    required this.preview,
    required this.backGlyph,
    this.flipBack = false,
    this.height = 69,
    this.buttonSize = 42,
    this.titleSize = 24,
    this.titleWeight = 700,
    this.backRadius = 99,
    this.border,
    this.background,
    this.backColor,
    this.buttonShadow = const [],
    this.titleShift = 0,
    this.reserveBackSpace = false,
    this.onBack,
  });

  final String title, backGlyph;
  final bool preview, flipBack;
  final double height, buttonSize, titleSize, backRadius, titleShift;
  final int titleWeight;
  final bool reserveBackSpace;
  final VoidCallback? onBack;
  final Color? border, background, backColor;
  final List<BoxShadow> buttonShadow;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final heading = Transform.translate(
      offset: Offset(titleShift, 0),
      child: Semantics(
        header: true,
        child: Text(
          title,
          textAlign: TextAlign.center,
          style: bbText(
            titleSize,
            p.text,
            weight: titleWeight,
            line: titleSize + 4,
          ),
        ),
      ),
    );
    return DecoratedBox(
      decoration: BoxDecoration(
        color: background ?? p.background,
        border: border == null
            ? null
            : Border(bottom: BorderSide(color: border!)),
        borderRadius: BorderRadius.vertical(
          bottom: Radius.circular(border == null ? 0 : 24),
        ),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (preview) const BloomPreviewStatus(),
          SizedBox(
            height: height,
            width: double.infinity,
            child: Stack(
              alignment: Alignment.center,
              children: [
                if (reserveBackSpace)
                  LayoutBuilder(
                    builder: (context, constraints) => Padding(
                      padding: constraints.maxWidth <= 360
                          ? EdgeInsetsDirectional.only(
                              start: 26 + buttonSize,
                              end: 14,
                            )
                          : EdgeInsets.zero,
                      child: heading,
                    ),
                  )
                else
                  heading,
                PositionedDirectional(
                  start: 20,
                  child: SizedBox.square(
                    dimension: buttonSize,
                    child: BloomAction(
                      onTap: onBack ?? () => Navigator.of(context).maybePop(),
                      label: bbCopy(context, 'رجوع', 'Back'),
                      color: backColor ?? p.background,
                      border: border,
                      radius: backRadius,
                      shadow: buttonShadow,
                      child: Center(
                        child: BloomGlyph(
                          backGlyph,
                          size: 20,
                          flip: flipBack,
                          color: p.text,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class BloomHomeIndicator extends StatelessWidget {
  const BloomHomeIndicator({super.key});
  @override
  Widget build(BuildContext context) =>
      BloomPage.desktop(MediaQuery.sizeOf(context).width)
      ? const SizedBox.shrink()
      : IgnorePointer(
          child: ExcludeSemantics(
            child: Align(
              alignment: Alignment.bottomCenter,
              child: Container(
                margin: const EdgeInsets.only(bottom: 9),
                width: 134,
                height: 5,
                decoration: BoxDecoration(
                  color: BloomColors.of(context).text,
                  borderRadius: BorderRadius.circular(3),
                ),
              ),
            ),
          ),
        );
}

void showBloomPage(BuildContext context, WidgetBuilder builder) {
  Navigator.of(context).push(MaterialPageRoute<void>(builder: builder));
}

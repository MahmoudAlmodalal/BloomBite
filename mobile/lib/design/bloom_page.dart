import 'package:material_ui/material_ui.dart';

import 'bloom_design.dart';

/// A mobile frame matching Figma's centered composition on wide preview windows.
class BloomPage extends StatelessWidget {
  const BloomPage({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: BloomColors.of(context).background,
    body: SafeArea(
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 480),
          child: SizedBox.expand(child: child),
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
    this.onBack,
  });

  final String title, backGlyph;
  final bool preview, flipBack;
  final double height, buttonSize, titleSize, backRadius, titleShift;
  final int titleWeight;
  final VoidCallback? onBack;
  final Color? border, background, backColor;
  final List<BoxShadow> buttonShadow;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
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
                Transform.translate(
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
                ),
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
  Widget build(BuildContext context) => IgnorePointer(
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

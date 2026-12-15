import 'package:material_ui/material_ui.dart';

import 'bloom_design.dart';
import 'bloom_page.dart';

class BloomStatusPage extends StatelessWidget {
  const BloomStatusPage({
    super.key,
    required this.preview,
    this.title,
    required this.heading,
    required this.caption,
    required this.glyph,
    this.backGlyph,
    required this.footer,
    this.extra,
    this.indicatorColor,
    this.illustrationWash,
    this.illustrationDots,
    this.bodyWash = false,
    this.onBack,
    this.captionWidth,
    this.captionMinHeight,
    this.accessibleCaption,
  });

  final bool preview;
  final String heading, caption, glyph;
  final String? title, backGlyph;
  final Widget footer;
  final Widget? extra;
  final VoidCallback? onBack;
  final double? captionWidth, captionMinHeight;
  final String? accessibleCaption;
  final Color? indicatorColor, illustrationWash;
  final List<(double, double, double)>? illustrationDots;
  final bool bodyWash;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    return BloomPage(
      child: Column(
        crossAxisAlignment: bodyWash
            ? CrossAxisAlignment.stretch
            : CrossAxisAlignment.center,
        children: [
          if (title == null)
            SizedBox(
              height: preview ? 110 : 64,
              child: preview
                  ? const Align(
                      alignment: Alignment.topCenter,
                      child: BloomPreviewStatus(),
                    )
                  : null,
            )
          else
            BloomPageTitle(
              title: title!,
              onBack: onBack,
              preview: preview,
              backGlyph: backGlyph!,
              flipBack: !en,
              height: 64,
              buttonSize: 44,
              backRadius: 16,
              titleSize: 20,
              buttonShadow: bbShadow,
            ),
          Expanded(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: bodyWash
                    ? const RadialGradient(
                        center: Alignment(-.73, -1.13),
                        radius: .45,
                        colors: [Color(0xFFFFEAEA), Color(0x00FFFFFF)],
                      )
                    : null,
              ),
              child: LayoutBuilder(
                builder: (context, constraints) => SingleChildScrollView(
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      minHeight: constraints.maxHeight,
                    ),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 21, 16, 20),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          _StatusIllustration(
                            glyph: glyph,
                            color: indicatorColor,
                            wash: illustrationWash,
                            dots: illustrationDots,
                          ),
                          const SizedBox(height: 38),
                          Semantics(
                            header: true,
                            child: Text(
                              heading,
                              textAlign: TextAlign.center,
                              style: bbText(
                                constraints.maxWidth > 350 ? 24 : 20,
                                p.text,
                                weight: 800,
                                line: 32,
                              ),
                            ),
                          ),
                          const SizedBox(height: 16),
                          ConstrainedBox(
                            constraints: BoxConstraints(
                              maxWidth: captionWidth ?? double.infinity,
                              minHeight: captionMinHeight ?? 0,
                            ),
                            child: Text(
                              caption,
                              semanticsLabel: accessibleCaption,
                              textAlign: TextAlign.center,
                              style: bbText(14, p.secondary, line: 20),
                            ),
                          ),
                          if (extra != null) ...[
                            const SizedBox(height: 16),
                            extra!,
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
          footer,
        ],
      ),
    );
  }
}

class _StatusIllustration extends StatelessWidget {
  const _StatusIllustration({
    required this.glyph,
    this.color,
    this.wash,
    this.dots,
  });
  final String glyph;
  final Color? color, wash;
  final List<(double, double, double)>? dots;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ink = color ?? p.brand;
    final fill = wash ?? p.wash;
    const defaultDots = <(double, double, double)>[
      (22.0, 40.0, 10.0),
      (160.0, 58.0, 8.0),
      (150.0, 150.0, 12.0),
      (30.0, 150.0, 7.0),
    ];
    return SizedBox.square(
      dimension: 190,
      child: Stack(
        alignment: Alignment.center,
        children: [
          for (final (size, paint) in [
            (190.0, fill.withValues(alpha: .5)),
            (140.0, fill),
            (84.0, p.background),
          ])
            Container(
              width: size,
              height: size,
              decoration: BoxDecoration(
                color: paint,
                shape: BoxShape.circle,
                boxShadow: size == 84
                    ? const [
                        BoxShadow(
                          color: Color(0x2EED0800),
                          blurRadius: 24,
                          offset: Offset(0, 10),
                        ),
                      ]
                    : null,
              ),
            ),
          for (final (x, y, size) in dots ?? defaultDots)
            PositionedDirectional(
              start: x,
              top: y,
              child: Container(
                width: size,
                height: size,
                decoration: BoxDecoration(
                  color: ink.withValues(alpha: .35),
                  shape: BoxShape.circle,
                ),
              ),
            ),
          BloomGlyph(glyph, size: 42, color: ink),
        ],
      ),
    );
  }
}

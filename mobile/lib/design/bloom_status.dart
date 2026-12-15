import 'package:material_ui/material_ui.dart';

import 'bloom_design.dart';
import 'bloom_page.dart';

class BloomStatusPage extends StatelessWidget {
  const BloomStatusPage({
    super.key,
    required this.preview,
    required this.title,
    required this.heading,
    required this.caption,
    required this.glyph,
    required this.backGlyph,
    required this.footer,
    this.extra,
  });

  final bool preview;
  final String title, heading, caption, glyph, backGlyph;
  final Widget footer;
  final Widget? extra;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    return BloomPage(
      child: Column(
        children: [
          BloomPageTitle(
            title: title,
            preview: preview,
            backGlyph: backGlyph,
            flipBack: !en,
            height: 64,
            buttonSize: 44,
            backRadius: 16,
            titleSize: 20,
            buttonShadow: bbShadow,
          ),
          Expanded(
            child: LayoutBuilder(
              builder: (context, constraints) => SingleChildScrollView(
                child: ConstrainedBox(
                  constraints: BoxConstraints(minHeight: constraints.maxHeight),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(16, 21, 16, 20),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        _StatusIllustration(glyph: glyph),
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
                        Text(
                          caption,
                          textAlign: TextAlign.center,
                          style: bbText(14, p.secondary, line: 20),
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
          footer,
        ],
      ),
    );
  }
}

class _StatusIllustration extends StatelessWidget {
  const _StatusIllustration({required this.glyph});
  final String glyph;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    const dots = [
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
            (190.0, p.wash.withValues(alpha: .5)),
            (140.0, p.wash),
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
          for (final (x, y, size) in dots)
            PositionedDirectional(
              start: x,
              top: y,
              child: Container(
                width: size,
                height: size,
                decoration: BoxDecoration(
                  color: p.brand.withValues(alpha: .35),
                  shape: BoxShape.circle,
                ),
              ),
            ),
          BloomGlyph(glyph, size: 42, color: p.brand),
        ],
      ),
    );
  }
}

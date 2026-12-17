import 'package:material_ui/material_ui.dart';
import 'package:flutter_svg/flutter_svg.dart';

/// V4 semantic paints from design/figma/foundations/02-semantic-color-modes.css.
final class BloomColors {
  const BloomColors(this.dark);

  final bool dark;
  Color get background => const Color(0xFFFFFFFF).inDark(dark, 0xFF0E1014);
  Color get elevated => const Color(0xFFF9FAFB).inDark(dark, 0xFF15181E);
  Color get card => const Color(0xFFFFFFFF).inDark(dark, 0xFF1A1D24);
  Color get wash => const Color(0xFFFFF1F0).inDark(dark, 0xFF2A1517);
  Color get text => const Color(0xFF111827).inDark(dark, 0xFFECEDEF);
  Color get secondary => const Color(0xFF4B5563).inDark(dark, 0xFFA6ABB5);
  Color get muted => const Color(0xFF6B7280).inDark(dark, 0xFF7D838E);
  Color get border => const Color(0xFFE5E7EB).inDark(dark, 0xFF2A2E37);
  Color get brand => const Color(0xFFEC0800).inDark(dark, 0xFFE5342A);
  Color get brandText => const Color(0xFFEC0800).inDark(dark, 0xFFFF6B61);

  static BloomColors of(BuildContext context) =>
      BloomColors(Theme.of(context).brightness == Brightness.dark);
}

extension on Color {
  Color inDark(bool dark, int value) => dark ? Color(value) : this;
}

String bbCopy(BuildContext context, String ar, String en) =>
    Directionality.of(context) == TextDirection.rtl ? ar : en;

TextStyle bbText(double size, Color color, {int weight = 400, double? line}) =>
    TextStyle(
      fontFamily: 'Almarai',
      fontSize: size,
      fontWeight: switch (weight) {
        800 => FontWeight.w800,
        700 => FontWeight.w700,
        _ => FontWeight.w400,
      },
      height: line == null ? null : line / size,
      color: color,
    );

class BloomGlyph extends StatelessWidget {
  const BloomGlyph(
    this.name, {
    super.key,
    this.size = 24,
    this.color,
    this.flip = false,
  });

  final String name;
  final double size;
  final Color? color;
  final bool flip;

  @override
  Widget build(BuildContext context) {
    final swatch = color;
    return Transform.flip(
      flipX: flip,
      child: SvgPicture.asset(
        'assets/figma/home-icons/$name.svg',
        width: size,
        height: name == 'signal' ? 12 : size,
        excludeFromSemantics: true,
        colorFilter: swatch == null
            ? null
            : ColorFilter.mode(swatch, BlendMode.srcIn),
      ),
    );
  }
}

const bbShadow = [
  BoxShadow(color: Color(0x14121726), blurRadius: 18, offset: Offset(0, 6)),
];
const bbBrandShadow = [
  BoxShadow(color: Color(0x47ED0800), blurRadius: 20, offset: Offset(0, 8)),
];

/// The V4 button surface without Material 3's ungrounded visuals.
class BloomAction extends StatelessWidget {
  const BloomAction({
    super.key,
    required this.child,
    this.onTap,
    this.label,
    this.selected,
    this.expanded,
    this.semanticContainer = false,
    this.color = Colors.transparent,
    this.radius = 20,
    this.border,
    this.shadow = const [],
  });

  final Widget child;
  final VoidCallback? onTap;
  final String? label;
  final bool? selected, expanded;
  final bool semanticContainer;
  final Color color;
  final double radius;
  final Color? border;
  final List<BoxShadow> shadow;

  @override
  Widget build(BuildContext context) {
    final outline = BorderRadius.circular(radius);
    return Semantics(
      container: semanticContainer || expanded != null,
      button: true,
      enabled: onTap != null,
      label: label,
      selected: selected,
      expanded: expanded,
      excludeSemantics: label != null,
      onTap: label == null ? null : onTap,
      child: DecoratedBox(
        decoration: BoxDecoration(borderRadius: outline, boxShadow: shadow),
        child: Material(
          type: MaterialType.button,
          color: color,
          shape: RoundedRectangleBorder(
            borderRadius: outline,
            side: border == null ? BorderSide.none : BorderSide(color: border!),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            excludeFromSemantics: label != null,
            child: child,
          ),
        ),
      ),
    );
  }
}

class BloomSectionHeading extends StatelessWidget {
  const BloomSectionHeading({
    super.key,
    required this.title,
    required this.subtitle,
    required this.glyph,
    this.link,
    this.onTap,
  });

  final String title;
  final String subtitle;
  final String glyph;
  final String? link;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final palette = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final heading = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Semantics(
          header: true,
          child: Row(
            children: [
              BloomGlyph(glyph, size: 26, color: palette.brand),
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  title,
                  style: bbText(24, palette.text, weight: 800, line: 32),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 4),
        Text(subtitle, style: bbText(12, palette.secondary, line: 16)),
      ],
    );
    final action = link == null
        ? null
        : BloomAction(
            onTap: onTap,
            radius: 8,
            child: Padding(
              padding: const EdgeInsetsDirectional.only(start: 4, top: 6),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    link!,
                    style: bbText(14, palette.brandText, weight: 700, line: 20),
                  ),
                  const SizedBox(width: 4),
                  BloomGlyph(
                    'back',
                    size: 16,
                    color: palette.brandText,
                    flip: en,
                  ),
                ],
              ),
            ),
          );
    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth < 310) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              heading,
              if (action != null)
                Align(alignment: AlignmentDirectional.centerEnd, child: action),
            ],
          );
        }
        return Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Expanded(child: heading),
            ?action,
          ],
        );
      },
    );
  }
}

/// Figma fill transform when the design uses a custom crop.
class BloomCrop extends StatelessWidget {
  const BloomCrop(
    this.asset, {
    super.key,
    required this.height,
    this.scale = 1,
    this.shift = 0,
  });

  final String asset;
  final double height;
  final double scale;
  final double shift;

  @override
  Widget build(BuildContext context) => ClipRect(
    child: SizedBox(
      height: height,
      child: Stack(
        fit: StackFit.expand,
        children: [
          Positioned(
            left: 0,
            right: 0,
            top: height * shift,
            height: height * scale,
            child: Image.asset(
              asset,
              fit: scale == 1 ? BoxFit.cover : BoxFit.fill,
              excludeFromSemantics: true,
            ),
          ),
        ],
      ),
    ),
  );
}

class BloomPreviewStatus extends StatelessWidget {
  const BloomPreviewStatus({super.key, this.ink});

  final Color? ink;

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.sizeOf(context).width >= 1024) {
      return const SizedBox.shrink();
    }
    final colors = BloomColors.of(context);
    return ExcludeSemantics(
      child: Directionality(
        textDirection: TextDirection.ltr,
        child: SizedBox(
          height: 46,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(28, 14, 24, 10),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  '9:41',
                  style: bbText(15, ink ?? colors.text, weight: 700, line: 18),
                ),
                BloomGlyph(
                  'signal',
                  size: 66,
                  color: ink ?? (colors.dark ? colors.text : null),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

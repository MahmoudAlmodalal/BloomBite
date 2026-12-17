import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';

class CommerceGlyph extends StatelessWidget {
  const CommerceGlyph(
    this.group,
    this.name, {
    super.key,
    required this.size,
    this.flip = false,
  });
  final String group, name;
  final double size;
  final bool flip;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final mode = p.dark
        ? '-dark-${en || (group == 'restaurant' && name == 'add') ? 'en' : 'ar'}'
        : '';
    return BloomGlyph('$group$mode-$name', size: size, flip: flip);
  }
}

class CommerceHeroButton extends StatelessWidget {
  const CommerceHeroButton({
    super.key,
    required this.group,
    required this.glyph,
    required this.label,
    this.size = 40,
    this.radius = 99,
    this.flip = false,
    this.onTap,
  });
  final String group, glyph, label;
  final double size, radius;
  final bool flip;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return SizedBox.square(
      dimension: size,
      child: BloomAction(
        label: label,
        onTap: onTap,
        radius: radius,
        color: p.dark ? p.background : const Color(0xE6FFFFFF),
        child: Center(
          child: CommerceGlyph(
            group,
            glyph,
            size: group == 'product' ? 22 : 20,
            flip: flip,
          ),
        ),
      ),
    );
  }
}

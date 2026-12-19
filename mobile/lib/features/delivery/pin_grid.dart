import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';

/// Offline coordinate picker. The grid represents degrees, not road distances.
class PinGrid extends StatefulWidget {
  const PinGrid({
    super.key,
    required this.latitude,
    required this.longitude,
    required this.onPlace,
  });
  final double? latitude, longitude;
  final void Function(double latitude, double longitude) onPlace;

  @override
  State<PinGrid> createState() => _PinGridState();
}

class _PinGridState extends State<PinGrid> {
  Offset? dragging;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final local = widget.latitude != null && widget.longitude != null;
    final centerLat = local ? widget.latitude! : 0.0;
    final centerLon = local ? widget.longitude! : 0.0;
    final north = local ? .001 : 90.0;
    final east = north * 2;
    final label = bbCopy(context, 'حرّك دبوس التوصيل', 'Move delivery pin');
    return Column(
      children: [
        Text(
          bbCopy(
            context,
            'أدخل الإحداثيات أو اضغط على الشبكة. اسحب الدبوس لضبط الموقع.',
            'Enter coordinates or tap the grid. Drag the pin to adjust.',
          ),
        ),
        const SizedBox(height: 12),
        Text(
          local
              ? bbCopy(context, 'شمال ↑ · ‎±0.001°', 'North ↑ · ±0.001°')
              : bbCopy(context, 'شمال ↑ · ‎±90°', 'North ↑ · ±90°'),
        ),
        AspectRatio(
          aspectRatio: 2,
          child: LayoutBuilder(
            builder: (context, bounds) {
              final size = bounds.biggest;
              void place(Offset offset) {
                final x = (offset.dx / size.width).clamp(0.0, 1.0);
                final y = (offset.dy / size.height).clamp(0.0, 1.0);
                widget.onPlace(
                  centerLat + (1 - 2 * y) * north,
                  centerLon + (2 * x - 1) * east,
                );
              }

              final position = dragging ?? size.center(Offset.zero);
              return Semantics(
                label: label,
                container: true,
                excludeSemantics: true,
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTapUp: (event) => place(event.localPosition),
                  onPanUpdate: (event) =>
                      setState(() => dragging = event.localPosition),
                  onPanEnd: (_) {
                    if (dragging != null) place(dragging!);
                    setState(() => dragging = null);
                  },
                  onPanCancel: () => setState(() => dragging = null),
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      ColoredBox(
                        color: colors.surfaceContainer,
                        child: GridPaper(
                          color: colors.outlineVariant,
                          interval: size.width / 2,
                          divisions: 2,
                          subdivisions: 2,
                        ),
                      ),
                      if (local || dragging != null)
                        Positioned(
                          left: position.dx - 16,
                          top: position.dy - 32,
                          child: Icon(
                            Icons.location_on,
                            color: colors.primary,
                            size: 32,
                          ),
                        ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

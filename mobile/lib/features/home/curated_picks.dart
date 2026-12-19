import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../discovery/discovery_repository.dart';
import 'featured_repository.dart';

class CuratedPicks extends StatefulWidget {
  const CuratedPicks({
    super.key,
    required this.repository,
    this.latitude,
    this.longitude,
    this.onOpenRestaurant,
    this.onOpenProduct,
  });

  final FeaturedRepository repository;
  final String? latitude;
  final String? longitude;
  final ValueChanged<DiscoveryRestaurant>? onOpenRestaurant;
  final ValueChanged<DiscoveryProduct>? onOpenProduct;

  @override
  State<CuratedPicks> createState() => _CuratedPicksState();
}

class _CuratedPicksState extends State<CuratedPicks> {
  List<DiscoveryTarget> _items = const [];
  bool _loaded = false;
  int _requestId = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant CuratedPicks oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.repository != widget.repository ||
        oldWidget.latitude != widget.latitude ||
        oldWidget.longitude != widget.longitude) {
      _load(clear: true);
    }
  }

  Future<void> _load({bool clear = false}) async {
    final requestId = ++_requestId;
    if (clear) {
      setState(() {
        _items = const [];
        _loaded = false;
      });
    }
    try {
      final items = await widget.repository.featured(
        latitude: widget.latitude,
        longitude: widget.longitude,
      );
      if (!mounted || requestId != _requestId) return;
      setState(() {
        _items = items;
        _loaded = true;
      });
    } catch (_) {
      if (!mounted || requestId != _requestId) return;
      setState(() {
        _items = const [];
        _loaded = true;
      });
    }
  }

  String _availabilityText(
    BuildContext context, {
    required bool open,
    required bool paused,
    bool? inStock,
  }) {
    if (paused) return bbCopy(context, 'متوقف مؤقتًا', 'Paused');
    if (!open) return bbCopy(context, 'مغلق', 'Closed');
    if (inStock == false) return bbCopy(context, 'نفد', 'Sold out');
    return bbCopy(context, 'متاح', 'Available');
  }

  @override
  Widget build(BuildContext context) {
    if (!_loaded || _items.isEmpty) return const SizedBox.shrink();

    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;

    return Column(
      key: const ValueKey('curated-picks'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 12,
      children: [
        BloomSectionHeading(
          title: bbCopy(context, 'اختيارات محررة', 'Curated picks'),
          subtitle: bbCopy(
            context,
            'اختيارات من فريق بلوم بايت',
            'Selected by BloomBite editors',
          ),
          glyph: 'store',
        ),
        for (final item in _items)
          switch (item) {
            DiscoveryRestaurant restaurant => BloomAction(
              key: ValueKey('curated-restaurant-${restaurant.id}'),
              onTap: widget.onOpenRestaurant == null
                  ? null
                  : () => widget.onOpenRestaurant!(restaurant),
              label: en ? restaurant.name.en : restaurant.name.ar,
              radius: 20,
              color: p.background,
              border: p.border,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 4,
                  children: [
                    Text(
                      en ? restaurant.name.en : restaurant.name.ar,
                      style: bbText(16, p.text, weight: 800, line: 22),
                    ),
                    Text(
                      en
                          ? restaurant.description.en
                          : restaurant.description.ar,
                      style: bbText(13, p.secondary, line: 18),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      _availabilityText(
                        context,
                        open: restaurant.open,
                        paused: restaurant.paused,
                      ),
                      style: bbText(
                        12,
                        restaurant.open && !restaurant.paused
                            ? p.brandText
                            : p.muted,
                        weight: 700,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            DiscoveryProduct product => BloomAction(
              key: ValueKey('curated-product-${product.id}'),
              onTap: widget.onOpenProduct == null
                  ? null
                  : () => widget.onOpenProduct!(product),
              label: en ? product.name.en : product.name.ar,
              radius: 20,
              color: p.background,
              border: p.border,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 4,
                  children: [
                    Text(
                      en ? product.name.en : product.name.ar,
                      style: bbText(16, p.text, weight: 800, line: 22),
                    ),
                    Text(
                      en
                          ? product.restaurantName.en
                          : product.restaurantName.ar,
                      style: bbText(13, p.secondary, line: 18),
                    ),
                    const SizedBox(height: 4),
                    Row(
                      spacing: 10,
                      children: [
                        Text(
                          '${product.price.amount} ${product.price.currency}',
                          textDirection: TextDirection.ltr,
                          style: bbText(14, p.brandText, weight: 800),
                        ),
                        Text(
                          _availabilityText(
                            context,
                            open: product.open,
                            paused: product.paused,
                            inStock: product.inStock,
                          ),
                          style: bbText(
                            12,
                            product.open && !product.paused && product.inStock
                                ? p.brandText
                                : p.muted,
                            weight: 700,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          },
      ],
    );
  }
}

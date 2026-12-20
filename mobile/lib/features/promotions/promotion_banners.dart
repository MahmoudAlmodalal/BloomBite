import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import 'promotions_repository.dart';

class PromotionBanners extends StatefulWidget {
  const PromotionBanners({
    super.key,
    required this.repository,
    this.onOpenRestaurant,
    this.onOpenProduct,
  });

  final PromotionsRepository repository;
  final ValueChanged<String>? onOpenRestaurant;
  final void Function(String restaurantId, String itemId)? onOpenProduct;

  @override
  State<PromotionBanners> createState() => _PromotionBannersState();
}

class _PromotionBannersState extends State<PromotionBanners> {
  List<PromotionBanner> _banners = const [];
  String? _locale;
  String? _notice;
  int _loadSeq = 0;
  int? _openingId;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final locale = Directionality.of(context) == TextDirection.ltr ? 'en' : 'ar';
    if (_locale != locale) {
      _locale = locale;
      _load(locale, clear: true);
    }
  }

  @override
  void didUpdateWidget(covariant PromotionBanners oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.repository != widget.repository) {
      final locale = _locale ?? 'ar';
      _load(locale, clear: true);
    }
  }

  Future<void> _load(String locale, {bool clear = false}) async {
    final seq = ++_loadSeq;
    if (clear) {
      _banners = const [];
      _notice = null;
    }
    try {
      final items = await widget.repository.banners(locale: locale);
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        _banners = items;
      });
    } catch (_) {
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        _banners = const [];
      });
    }
  }

  Future<void> _open(PromotionBanner banner) async {
    if (_openingId != null) return;
    final locale = _locale ?? 'ar';
    setState(() {
      _openingId = banner.id;
      _notice = null;
    });
    try {
      final fresh = await widget.repository.banner(banner.id, locale: locale);
      if (!mounted) return;
      if (fresh == null) {
        setState(() {
          _banners = _banners.where((b) => b.id != banner.id).toList();
          _openingId = null;
          _notice = bbCopy(
            context,
            'هذا العرض لم يعد متاحًا.',
            'This promotion is no longer available.',
          );
        });
        return;
      }
      setState(() => _openingId = null);
      if (fresh.itemId case final itemId?) {
        widget.onOpenProduct?.call(fresh.restaurantId, itemId);
      } else {
        widget.onOpenRestaurant?.call(fresh.restaurantSlug);
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _banners = _banners.where((b) => b.id != banner.id).toList();
        _openingId = null;
        _notice = bbCopy(
          context,
          'هذا العرض لم يعد متاحًا.',
          'This promotion is no longer available.',
        );
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_banners.isEmpty && _notice == null) return const SizedBox.shrink();
    final p = BloomColors.of(context);
    return Column(
      key: const ValueKey('promotion-banners'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 12,
      children: [
        if (_notice case final notice?)
          Semantics(
            liveRegion: true,
            child: Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: p.wash,
                border: Border.all(color: p.border),
                borderRadius: BorderRadius.circular(14),
              ),
              child: Text(
                notice,
                style: bbText(13, p.brandText, weight: 700, line: 18),
              ),
            ),
          ),
        for (final banner in _banners)
          BloomAction(
            key: ValueKey('promotion-banner-${banner.id}'),
            onTap: _openingId == null ? () => _open(banner) : null,
            label: banner.title,
            radius: 20,
            color: p.background,
            border: p.border,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SizedBox(
                    height: 140,
                    child: Image.network(
                      banner.imageUrl,
                      fit: BoxFit.cover,
                      excludeFromSemantics: true,
                      errorBuilder: (context, error, stackTrace) => ColoredBox(
                        color: p.wash,
                        child: const Center(
                          child: Icon(Icons.local_offer_outlined),
                        ),
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 12,
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            banner.title,
                            style: bbText(16, p.text, weight: 800, line: 22),
                          ),
                        ),
                        if (_openingId == banner.id)
                          const SizedBox.square(
                            dimension: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        else
                          BloomGlyph(
                            'discovery-decideChevron',
                            size: 16,
                            color: p.brandText,
                            flip: Directionality.of(context) == TextDirection.ltr,
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

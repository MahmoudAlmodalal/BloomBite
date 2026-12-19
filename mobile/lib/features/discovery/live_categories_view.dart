import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../identity/customer_session.dart';
import 'categories_repository.dart';
import 'discovery_repository.dart';

class LiveCategoriesView extends StatefulWidget {
  const LiveCategoriesView({
    super.key,
    required this.repository,
    this.session,
    this.initialSlug,
  });

  final CategoriesRepository repository;
  final CustomerSession? session;
  final String? initialSlug;

  @override
  State<LiveCategoriesView> createState() => _LiveCategoriesViewState();
}

class _LiveCategoriesViewState extends State<LiveCategoriesView> {
  List<MarketplaceCategory>? _categories;
  String? _selectedSlug;
  bool _loading = true;
  bool _failed = false;
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    _selectedSlug = widget.initialSlug;
    widget.session?.destination.addListener(_onDestinationChanged);
    unawaited(_load());
  }

  @override
  void dispose() {
    widget.session?.destination.removeListener(_onDestinationChanged);
    super.dispose();
  }

  void _onDestinationChanged() {
    unawaited(_load());
  }

  Future<void> _load() async {
    final generation = ++_generation;
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final destination = widget.session?.destination.value;
      final items = await widget.repository.fetchCategories(
        latitude: destination?.latitude,
        longitude: destination?.longitude,
      );
      if (!mounted || generation != _generation) return;
      final slugs = items.map((c) => c.slug).toSet();
      setState(() {
        _categories = items;
        _selectedSlug = slugs.contains(_selectedSlug)
            ? _selectedSlug
            : (items.isNotEmpty ? items.first.slug : null);
        _loading = false;
      });
    } catch (_) {
      if (!mounted || generation != _generation) return;
      setState(() {
        _failed = true;
        _loading = false;
      });
    }
  }

  void _openTarget(DiscoveryTarget target) {
    final route = switch (target) {
      DiscoveryRestaurant(:final slug) => '/restaurants/$slug',
      DiscoveryProduct(:final restaurantId, :final id) =>
        '/products/$restaurantId/$id',
    };
    Navigator.pushNamed(context, route);
  }

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;

    Widget body;
    if (_loading) {
      body = Center(
        child: Text(
          bbCopy(context, 'جاري تحميل الأصناف...', 'Loading categories...'),
          style: bbText(15, p.secondary),
        ),
      );
    } else if (_failed) {
      body = Center(
        child: Text(
          bbCopy(
            context,
            'الأصناف غير متوفرة حالياً.',
            'Categories are currently unavailable.',
          ),
          style: bbText(15, p.secondary),
        ),
      );
    } else if (_categories == null || _categories!.isEmpty) {
      body = Center(
        child: Text(
          bbCopy(
            context,
            'لا توجد أصناف بها عروض متاحة لهذه المنطقة.',
            'No categories have available listings for this area.',
          ),
          style: bbText(15, p.secondary),
        ),
      );
    } else {
      final categories = _categories!;
      final active = categories.firstWhere(
        (c) => c.slug == _selectedSlug,
        orElse: () => categories.first,
      );
      body = ListView(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final category in categories)
                ChoiceChip(
                  key: ValueKey('category-chip-${category.slug}'),
                  label: Text(
                    en
                        ? '${category.name.en} (${category.items.length})'
                        : '${category.name.ar} (${category.items.length})',
                  ),
                  selected: category.slug == active.slug,
                  onSelected: (_) =>
                      setState(() => _selectedSlug = category.slug),
                ),
            ],
          ),
          const SizedBox(height: 16),
          Text(
            en ? active.name.en : active.name.ar,
            style: bbText(18, p.text, weight: 700),
          ),
          const SizedBox(height: 12),
          for (final target in active.items) ...[
            _CategoryTargetCard(
              target: target,
              en: en,
              onTap: () => _openTarget(target),
            ),
            const SizedBox(height: 10),
          ],
        ],
      );
    }

    return BloomPage(
      expansive: true,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
            child: Row(
              children: [
                IconButton(
                  tooltip: bbCopy(context, 'رجوع', 'Back'),
                  onPressed: () => Navigator.maybePop(context),
                  icon: const Icon(Icons.arrow_back),
                ),
                Expanded(
                  child: Text(
                    bbCopy(context, 'كل الأصناف', 'All categories'),
                    style: bbText(20, p.text, weight: 700),
                  ),
                ),
              ],
            ),
          ),
          Expanded(child: body),
        ],
      ),
    );
  }
}

class _CategoryTargetCard extends StatelessWidget {
  const _CategoryTargetCard({
    required this.target,
    required this.en,
    required this.onTap,
  });

  final DiscoveryTarget target;
  final bool en;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final open = switch (target) {
      DiscoveryRestaurant(:final open) => open,
      DiscoveryProduct(:final open) => open,
    };
    final paused = switch (target) {
      DiscoveryRestaurant(:final paused) => paused,
      DiscoveryProduct(:final paused) => paused,
    };
    final statuses = [
      if (!open) bbCopy(context, 'مغلق', 'Closed'),
      if (paused) bbCopy(context, 'الطلبات متوقفة', 'Ordering paused'),
      if (target is DiscoveryProduct && !(target as DiscoveryProduct).inStock)
        bbCopy(context, 'نفد المخزون', 'Sold out'),
    ];
    final prefix = target is DiscoveryRestaurant ? 'restaurant' : 'product';

    return Semantics(
      button: true,
      child: InkWell(
        key: ValueKey('category-target-$prefix-${target.id}'),
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: p.elevated,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: p.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (target case DiscoveryProduct(:final restaurantName))
                Text(
                  en ? restaurantName.en : restaurantName.ar,
                  style: bbText(12, p.secondary),
                ),
              Text(
                en ? target.name.en : target.name.ar,
                style: bbText(16, p.text, weight: 700),
              ),
              const SizedBox(height: 2),
              Text(
                en ? target.description.en : target.description.ar,
                style: bbText(13, p.secondary),
              ),
              if (target case DiscoveryProduct(:final price)) ...[
                const SizedBox(height: 4),
                Text(
                  '${price.amount} ${price.currency}',
                  style: bbText(13, p.brandText, weight: 700),
                ),
              ],
              if (statuses.isNotEmpty) ...[
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  children: [
                    for (final status in statuses)
                      Text(status, style: bbText(12, p.brandText, weight: 600)),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

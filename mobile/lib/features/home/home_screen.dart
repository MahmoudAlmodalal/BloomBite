import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../commerce/demo_cart.dart';
import 'home_discovery.dart';
import 'home_feed.dart';
import 'home_header.dart';

/// Figma V4 Home: 180:636, 357:1650, 338:1612, 342:2303.
class HomeScreen extends StatelessWidget {
  const HomeScreen({
    super.key,
    required this.preview,
    this.count = 2,
    this.onSearch,
    this.onCategories,
    this.onResults,
    this.onBurger,
    this.onPasta,
    this.onRestaurant,
    this.catalog,
    this.banners,
    this.featured,
    this.onCartAdd,
    this.onCoupons,
    this.onAddress,
    this.liveDelivery = false,
    this.onNotifications,
    this.onTab,
    this.enabledTabs,
  });

  final bool preview;
  final bool liveDelivery;
  final int count;
  final Widget? catalog;
  final Widget? banners;
  final Widget? featured;
  final VoidCallback? onSearch,
      onCategories,
      onResults,
      onBurger,
      onPasta,
      onRestaurant,
      onAddress,
      onCoupons,
      onNotifications;
  final ValueChanged<DemoDish>? onCartAdd;
  final ValueChanged<BloomTab>? onTab;
  final Set<BloomTab>? enabledTabs;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final width = MediaQuery.sizeOf(context).width;
    final desktop = BloomPage.desktop(width);
    final featuredBanner = HomeFeaturedPizza(
      onPizza: onResults,
      onCoupons: onCoupons,
    );
    final categories = HomeCategories(
      actions: {'pizza': onResults, 'burger': onBurger, 'pasta': onPasta},
      onSeeAll: onCategories,
    );
    final dishes = HomeDishes(onSeeAll: onCategories, onAdd: onCartAdd);
    final kitchens = const HomeKitchens();
    final restaurants = HomeRestaurants(onRestaurant: onRestaurant);
    const gap = SizedBox(height: 16);
    return Scaffold(
      backgroundColor: p.background,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: BloomPage.measure(width, expansive: true),
            ),
            child: Stack(
              children: [
                PositionedDirectional(
                  end: -150,
                  top: -150,
                  child: IgnorePointer(
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: p.wash,
                        boxShadow: [
                          BoxShadow(
                            color: p.wash,
                            blurRadius: 42,
                            spreadRadius: 6,
                          ),
                        ],
                      ),
                      child: const SizedBox.square(dimension: 320),
                    ),
                  ),
                ),
                Positioned.fill(
                  child: Column(
                    children: [
                      HomeHeader(
                        preview: preview,
                        onSearch: onSearch,
                        onCategories: onCategories,
                        onAddress: onAddress,
                        liveDelivery: liveDelivery,
                        onNotifications: onNotifications,
                      ),
                      Expanded(
                        child: ListView(
                          padding: EdgeInsets.fromLTRB(
                            17,
                            9,
                            17,
                            preview ? 120 : 102,
                          ),
                          children: [
                            if (!preview) ...[
                              if (banners != null) ...[banners!, gap],
                              if (catalog != null) ...[catalog!, gap],
                              if (featured != null) ...[featured!, gap],
                              if (onCategories != null)
                                if (featured != null || catalog != null || banners != null)
                                  _BrowseCategoriesButton(onTap: onCategories!)
                                else
                                  HomeCategories(onSeeAll: onCategories),
                            ] else if (desktop) ...[
                              if (catalog != null) ...[
                                catalog!,
                                const SizedBox(height: 24),
                                Text(
                                  bbCopy(
                                    context,
                                    'معاينة تجريبية',
                                    'Demo preview',
                                  ),
                                  style: bbText(18, p.secondary, weight: 700),
                                ),
                                gap,
                              ],
                              Row(
                                key: const ValueKey('desktop-home-discovery'),
                                spacing: 24,
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Expanded(
                                    flex: 5,
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.stretch,
                                      children: [
                                        featuredBanner,
                                        gap,
                                        BrowseDemoMenu(onTap: onCategories),
                                      ],
                                    ),
                                  ),
                                  Expanded(flex: 6, child: dishes),
                                ],
                              ),
                              gap,
                              categories,
                              gap,
                              kitchens,
                              if (catalog == null) ...[gap, restaurants],
                            ] else ...[
                              if (catalog != null) ...[
                                catalog!,
                                const SizedBox(height: 24),
                                Text(
                                  bbCopy(
                                    context,
                                    'معاينة تجريبية',
                                    'Demo preview',
                                  ),
                                  style: bbText(18, p.secondary, weight: 700),
                                ),
                                gap,
                              ],
                              featuredBanner,
                              gap,
                              categories,
                              gap,
                              dishes,
                              gap,
                              BrowseDemoMenu(onTap: onCategories),
                              gap,
                              kitchens,
                              if (catalog == null) ...[gap, restaurants],
                            ],
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: 0,
                  child: Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 660),
                      child: BloomNav(
                        preview: preview,
                        count: count,
                        onTab: onTab,
                        enabledTabs: enabledTabs,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _BrowseCategoriesButton extends StatelessWidget {
  const _BrowseCategoriesButton({required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final label = bbCopy(context, 'تصفّح التصنيفات', 'Browse categories');
    return BloomAction(
      key: const ValueKey('browse-categories'),
      onTap: onTap,
      label: label,
      radius: 20,
      color: p.background,
      border: p.border,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 52),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  label,
                  style: bbText(15, p.text, weight: 800, line: 20),
                ),
              ),
              BloomGlyph(
                'discovery-decideChevron',
                size: 18,
                color: p.brandText,
                flip: Directionality.of(context) == TextDirection.ltr,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

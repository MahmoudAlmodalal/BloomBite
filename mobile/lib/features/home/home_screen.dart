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
    final featured = HomeFeaturedPizza(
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
                            if (catalog != null) ...[
                              catalog!,
                              const SizedBox(height: 24),
                              Text(
                                bbCopy(context, 'معاينة تجريبية', 'Demo preview'),
                                style: bbText(18, p.secondary, weight: 700),
                              ),
                              gap,
                            ],
                            if (desktop) ...[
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
                                        featured,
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
                              featured,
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

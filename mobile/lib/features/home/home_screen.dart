import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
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
    this.onProduct,
    this.onRestaurant,
    this.onCartAdd,
    this.onDeals,
    this.onAddress,
    this.onNotifications,
    this.onTab,
    this.enabledTabs,
  });

  final bool preview;
  final int count;
  final VoidCallback? onSearch,
      onCategories,
      onResults,
      onProduct,
      onRestaurant,
      onAddress,
      onDeals,
      onNotifications;
  final ValueChanged<String>? onCartAdd;
  final ValueChanged<BloomTab>? onTab;
  final Set<BloomTab>? enabledTabs;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Scaffold(
      backgroundColor: p.background,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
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
                        onFilters: onCategories,
                        onAddress: onAddress,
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
                            HomeDeals(onOrder: onResults, onTitle: onDeals),
                            const SizedBox(height: 16),
                            HomeCategories(
                              onCategory: onResults == null
                                  ? null
                                  : (_) => onResults!(),
                              onSeeAll: onCategories,
                            ),
                            const SizedBox(height: 16),
                            HomeDishes(
                              onOpen: onProduct,
                              onSeeAll: onCategories,
                              onAdd: onCartAdd,
                            ),
                            const SizedBox(height: 16),
                            DecideForMe(onTap: onResults),
                            const SizedBox(height: 16),
                            HomeKitchens(onRestaurant: onRestaurant),
                            const SizedBox(height: 16),
                            HomeRestaurants(onRestaurant: onRestaurant),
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
                  child: BloomNav(
                    preview: preview,
                    count: count,
                    onTab: onTab,
                    enabledTabs: enabledTabs,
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

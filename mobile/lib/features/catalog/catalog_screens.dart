import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../identity/customer_session.dart';
import '../commerce/live_cart.dart';
import 'catalog_menu.dart';
import 'catalog_product.dart';
import 'catalog_repository.dart';
import 'catalog_request.dart';

class RestaurantList extends StatelessWidget {
  const RestaurantList({
    super.key,
    required this.repository,
    required this.onLanguage,
  });
  final CatalogRepository repository;
  final VoidCallback onLanguage;

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                bbCopy(context, 'المطاعم', 'Restaurants'),
                style: bbText(20, colors.text, weight: 800),
              ),
            ),
            _LanguageButton(onTap: onLanguage),
          ],
        ),
        CatalogRequest<List<Restaurant>>(
          load: repository.listRestaurants,
          builder: (context, restaurants) {
            if (restaurants.isEmpty) {
              return Text(
                bbCopy(
                  context,
                  'لا توجد مطاعم متاحة.',
                  'No restaurants available.',
                ),
                style: bbText(16, colors.secondary),
              );
            }
            return LayoutBuilder(
              builder: (context, constraints) {
                final columns = (constraints.maxWidth / 320).floor().clamp(
                  1,
                  4,
                );
                final width =
                    (constraints.maxWidth - (columns - 1) * 16) / columns;
                return Wrap(
                  spacing: 16,
                  runSpacing: 16,
                  children: [
                    for (final restaurant in restaurants)
                      SizedBox(
                        key: ValueKey(restaurant.id),
                        width: width,
                        child: _RestaurantCard(restaurant: restaurant),
                      ),
                  ],
                );
              },
            );
          },
        ),
      ],
    );
  }
}

class _RestaurantCard extends StatelessWidget {
  const _RestaurantCard({required this.restaurant});
  final Restaurant restaurant;

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    return BloomAction(
      onTap: () =>
          Navigator.pushNamed(context, '/restaurants/${restaurant.slug}'),
      border: colors.border,
      color: colors.card,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(height: 140, child: CatalogImage(url: restaurant.coverUrl)),
          Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              spacing: 6,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  restaurant.name.inContext(context),
                  style: bbText(18, colors.text, weight: 800),
                ),
                Text(
                  restaurant.description.inContext(context),
                  style: bbText(14, colors.secondary),
                ),
                Text(
                  bbCopy(context, 'عرض القائمة', 'View menu'),
                  style: bbText(14, colors.brandText, weight: 700),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class CatalogScreen extends StatelessWidget {
  const CatalogScreen({
    super.key,
    this.session,
    required this.repository,
    required this.slug,
    required this.onLanguage,
  });
  final CatalogRepository repository;
  final String slug;
  final CustomerSession? session;
  final VoidCallback onLanguage;

  @override
  Widget build(BuildContext context) {
    void back() => Navigator.popUntil(context, (route) => route.isFirst);
    return _CatalogFrame(
      onLanguage: onLanguage,
      onBack: back,
      backLabel: bbCopy(context, 'المطاعم', 'Restaurants'),
      child: CatalogRequest<Menu>(
        key: ValueKey(slug),
        load: () => repository.getMenu(slug),
        onBack: back,
        builder: (context, menu) => CatalogMenu(menu: menu, session: session),
      ),
    );
  }
}

class CatalogProductScreen extends StatelessWidget {
  const CatalogProductScreen({
    required this.cart,
    super.key,
    required this.repository,
    required this.restaurantId,
    required this.itemId,
    required this.onLanguage,
  });
  final CatalogRepository repository;
  final String restaurantId, itemId;
  final LiveCart cart;
  final VoidCallback onLanguage;

  @override
  Widget build(BuildContext context) {
    void back() => Navigator.pop(context);
    return _CatalogFrame(
      onLanguage: onLanguage,
      onBack: back,
      backLabel: bbCopy(context, 'رجوع', 'Back'),
      child: CatalogRequest<Product>(
        key: ValueKey((restaurantId, itemId)),
        load: () => repository.getProduct(restaurantId, itemId),
        onBack: back,
        builder: (context, product) => CatalogProduct(
          product: product,
          restaurantId: restaurantId,
          cart: cart,
        ),
      ),
    );
  }
}

class _CatalogFrame extends StatelessWidget {
  const _CatalogFrame({
    required this.onLanguage,
    required this.onBack,
    required this.backLabel,
    required this.child,
  });
  final VoidCallback onLanguage, onBack;
  final String backLabel;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Row(
                children: [
                  TextButton(onPressed: onBack, child: Text(backLabel)),
                  const Spacer(),
                  _LanguageButton(onTap: onLanguage),
                ],
              ),
            ),
            Expanded(child: child),
          ],
        ),
      ),
    );
  }
}

class _LanguageButton extends StatelessWidget {
  const _LanguageButton({required this.onTap});
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => TextButton(
    onPressed: onTap,
    child: Text(bbCopy(context, 'English', 'العربية')),
  );
}

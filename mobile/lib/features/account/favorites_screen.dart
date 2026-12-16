import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../../design/bloom_status.dart';
import '../commerce/cart_screen.dart';
import '../commerce/demo_cart.dart';
import '../home/home_header.dart';

String _glyph(BuildContext c, String name) =>
    'favorites-${bbCopy(c, 'ar', 'en')}-dark-$name';

const _dishes = [
  [
    (
      'Pasta Alfredo',
      'باستا ألفريدو',
      '4.7',
      28,
      'account/pasta-alfredo.jpg',
      131.0,
    ),
    (
      'Margherita Pizza',
      'بيتزا مارغريتا',
      '4.8',
      22,
      'search/napoli.jpg',
      126.33,
    ),
    (
      'Pepperoni Pizza',
      'بيتزا بيبروني',
      '4.8',
      25,
      'home/offer-pizza.jpg',
      126.33,
    ),
  ],
  [
    (
      'French Fries',
      'بطاطس مقلية',
      '4.8 (560)',
      12,
      'account/french-fries.jpg',
      131.0,
    ),
    (
      'Crispy Chicken Burger',
      'برجر دجاج مقرمش',
      '4.7 (890)',
      24,
      'account/crispy-chicken-burger.jpg',
      131.0,
    ),
    (
      'Classic Burger',
      'برجر كلاسيك',
      '4.8 (1,120)',
      25,
      'home/popular-burger.jpg',
      131.0,
    ),
  ],
];

/// Favorites includes Arabic Light 272:1319, English Light 368:2354 and
/// Dark 365:2086 / 369:1827.
class FavoritesScreen extends StatelessWidget {
  const FavoritesScreen({
    super.key,
    required this.preview,
    required this.cart,
    required this.cartPage,
    required this.ordersPage,
    required this.restaurantPage,
    required this.productPage,
    this.accountPage,
    this.emptyPage,
  });
  final bool preview;
  final DemoCart cart;
  final WidgetBuilder cartPage, ordersPage, restaurantPage, productPage;
  final WidgetBuilder? accountPage, emptyPage;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    return BloomPage(
      child: ScrollConfiguration(
        behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
        child: Stack(
          children: [
            Column(
              children: [
                BloomPageTitle(
                  title: bbCopy(context, 'المفضلة', 'Favorites'),
                  preview: preview,
                  backGlyph: p.dark
                      ? ar
                            ? _glyph(context, 'back')
                            : 'orders-en-dark-back'
                      : 'coupons-back',
                  flipBack: ar,
                  height: 64,
                  buttonSize: 44,
                  backRadius: 16,
                  titleSize: 20,
                  buttonShadow: bbShadow,
                ),
                const Padding(
                  padding: EdgeInsets.fromLTRB(20, 0, 20, 31),
                  child: _Search(),
                ),
                Expanded(
                  child: ListView(
                    padding: const EdgeInsets.only(bottom: 116),
                    children: [
                      for (int i = 0; i < 2; i++) ...[
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 20),
                          child: _RestaurantTile(
                            burger: i == 1,
                            onTap: () => showBloomPage(context, restaurantPage),
                          ),
                        ),
                        const SizedBox(height: 14),
                        SizedBox(
                          height: i == 1 && !ar ? 220 : 200,
                          child: ListView.separated(
                            scrollDirection: Axis.horizontal,
                            padding: const EdgeInsets.symmetric(horizontal: 20),
                            itemCount: 3,
                            separatorBuilder: (_, _) =>
                                const SizedBox(width: 8),
                            itemBuilder: (context, j) {
                              final d = _dishes[i][j];
                              return Align(
                                alignment: Alignment.topCenter,
                                child: _DishTile(
                                  title: ar ? d.$2 : d.$1,
                                  rating: d.$3,
                                  amount: d.$4,
                                  photo: d.$5,
                                  width: d.$6,
                                  height: i == 1 && j == 1 && !ar ? 220 : 200,
                                  burger: i == 1,
                                  onTap: () =>
                                      showBloomPage(context, productPage),
                                  onEmpty: emptyPage == null
                                      ? null
                                      : () => Navigator.of(context)
                                            .pushReplacement(
                                              MaterialPageRoute<void>(
                                                builder: emptyPage!,
                                              ),
                                            ),
                                ),
                              );
                            },
                          ),
                        ),
                        const SizedBox(height: 14),
                      ],
                    ],
                  ),
                ),
              ],
            ),
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              child: _FavoritesNav(
                cart: cart,
                preview: preview,
                cartPage: cartPage,
                ordersPage: ordersPage,
                accountPage: accountPage,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Search extends StatelessWidget {
  const _Search();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final label = bbCopy(context, 'شو نفسك تاكل؟', 'What are you craving?');
    return SizedBox(
      height: 48,
      child: BloomAction(
        label: label,
        radius: 16,
        border: p.dark ? p.border : const Color(0xFFF0F1F3),
        color: Color(p.dark ? 0xFF15181E : 0xFFF6F7F8),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 15),
          child: Row(
            spacing: 10,
            children: [
              BloomGlyph(
                _glyph(context, 'search'),
                size: 20,
                color: p.dark ? null : p.brand,
              ),
              SizedBox(width: 2, height: 20, child: ColoredBox(color: p.brand)),
              Expanded(
                child: Text(label, style: bbText(14, p.muted, line: 20)),
              ),
              BloomGlyph(_glyph(context, 'mic'), size: 20),
            ],
          ),
        ),
      ),
    );
  }
}

class _RestaurantTile extends StatelessWidget {
  const _RestaurantTile({required this.burger, required this.onTap});
  final bool burger;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final title = burger
        ? bbCopy(context, 'برجر هب', 'Burger Hub')
        : bbCopy(context, 'مطعم إيطاليانو', 'Italiano Restaurant');
    final subtitle = burger
        ? bbCopy(context, 'برجر ووجبات سريعة', 'Burgers & fast food')
        : bbCopy(context, 'أطباق إيطالية أصلية', 'Authentic Italian dishes');
    return SizedBox(
      height: 94,
      child: BloomAction(
        radius: 22,
        color: Color(p.dark ? 0xFF15181E : 0xFFF6F7F8),
        border: p.dark ? p.border : const Color(0xFFF0F1F3),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            spacing: 12,
            children: [
              Container(
                width: 66,
                height: 66,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: Color(burger ? 0xFFF56B1F : 0xFF8C141A),
                  borderRadius: BorderRadius.circular(18),
                ),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  spacing: 2,
                  children: [
                    BloomGlyph(
                      _glyph(context, burger ? 'burger' : 'chef'),
                      size: p.dark ? 26 : 17,
                    ),
                    Text(
                      burger ? 'Burger Hub' : 'Italiano',
                      style: bbText(
                        burger ? 7 : 9,
                        Colors.white,
                        weight: 700,
                        line: 11,
                      ),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisAlignment: MainAxisAlignment.center,
                  spacing: 4,
                  children: [
                    Row(
                      spacing: 6,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Flexible(
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            alignment: AlignmentDirectional.centerStart,
                            child: Text(
                              title,
                              style: bbText(20, p.text, weight: 700, line: 28),
                            ),
                          ),
                        ),
                        Container(
                          width: 18,
                          height: 18,
                          alignment: Alignment.center,
                          decoration: const BoxDecoration(
                            shape: BoxShape.circle,
                            color: Color(0xFF1D4ED8),
                          ),
                          child: BloomGlyph(
                            _glyph(context, 'verified'),
                            size: 12,
                          ),
                        ),
                      ],
                    ),
                    Text(
                      subtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: bbText(12, p.secondary, line: 16),
                    ),
                    FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: AlignmentDirectional.centerStart,
                      child: Row(
                        spacing: 4,
                        children: [
                          BloomGlyph(
                            _glyph(context, 'star'),
                            size: 14,
                            color: p.dark ? null : const Color(0xFF92400E),
                          ),
                          Text(
                            burger ? '4.7 (2,340)' : '4.8 (1,590)',
                            textDirection: TextDirection.ltr,
                            style: bbText(12, p.secondary, line: 16),
                          ),
                          if (p.dark)
                            Text('  |  ', style: bbText(12, p.border))
                          else
                            const SizedBox(width: 12),
                          BloomGlyph(
                            _glyph(context, 'clock'),
                            size: 14,
                            color: p.dark ? null : p.secondary,
                          ),
                          Text(
                            burger
                                ? bbCopy(
                                    context,
                                    '\u206620 - 30\u2069 دقيقة',
                                    '20 - 30 min',
                                  )
                                : bbCopy(
                                    context,
                                    '\u206625 - 35\u2069 دقيقة',
                                    '25 - 35 min',
                                  ),
                            style: bbText(12, p.secondary, line: 16),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              Container(
                width: 40,
                height: 40,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: p.background,
                  borderRadius: BorderRadius.circular(14),
                ),
                child: BloomGlyph(
                  _glyph(context, 'chevron'),
                  size: 18,
                  color: p.dark ? null : p.text,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _DishTile extends StatelessWidget {
  const _DishTile({
    required this.title,
    required this.rating,
    required this.amount,
    required this.photo,
    required this.width,
    required this.height,
    required this.burger,
    required this.onTap,
    this.onEmpty,
  });
  final String title, rating, photo;
  final int amount;
  final double width, height;
  final bool burger;
  final VoidCallback onTap;
  final VoidCallback? onEmpty;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final light = !p.dark;
    final content = Padding(
      padding: const EdgeInsets.all(6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 6,
        children: [
          SizedBox(
            height: 100,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: Stack(
                fit: StackFit.expand,
                children: [
                  Image.asset(
                    'assets/figma/$photo',
                    fit: BoxFit.cover,
                    excludeFromSemantics: true,
                  ),
                  PositionedDirectional(
                    start: 8,
                    top: 6,
                    child: SizedBox.square(
                      dimension: 30,
                      child: BloomAction(
                        onTap: light ? onEmpty : null,
                        label: light
                            ? bbCopy(
                                context,
                                'عرض المفضلة الفارغة: $title',
                                'Empty favorites: $title',
                              )
                            : null,
                        color: p.background,
                        radius: 99,
                        child: Center(
                          child: BloomGlyph(
                            _glyph(context, 'heart'),
                            size: 16,
                            color: light ? p.brand : null,
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          Text(
            title,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: bbText(14, p.text, weight: 700, line: 20),
          ),
          Row(
            mainAxisAlignment: burger
                ? MainAxisAlignment.end
                : MainAxisAlignment.start,
            spacing: 3,
            textDirection: ar && burger ? TextDirection.ltr : null,
            children: [
              BloomGlyph(
                _glyph(context, ar && burger ? 'burgerDishStar' : 'dishStar'),
                size: 13,
                color: light
                    ? (burger
                          ? const Color(0xFF92400E)
                          : const Color(0xFFF59E0B))
                    : null,
              ),
              Text(
                rating,
                textDirection: TextDirection.ltr,
                style: bbText(12, p.secondary, line: 16),
              ),
            ],
          ),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            spacing: 3,
            children: [
              CartAmount(amount, color: p.brandText, size: 15),
              SizedBox(
                width: 34,
                height: 30,
                child: BloomAction(
                  onTap: onTap,
                  label: bbCopy(
                    context,
                    'عرض الوجبة: $title',
                    'View dish: $title',
                  ),
                  radius: 10,
                  color: p.brand,
                  child: Center(
                    child: BloomGlyph(_glyph(context, 'cart'), size: 17),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
    return SizedBox(
      width: width,
      height: height,
      child: BloomAction(
        onTap: onTap,
        color: p.background,
        radius: 18,
        border: p.dark ? p.border : null,
        shadow: p.dark ? const [] : bbShadow,
        child: content,
      ),
    );
  }
}

/// Empty Favorites 336:587, 357:6035, 338:5198 and 342:6223. No saved item is
/// deleted.
class EmptyFavoritesScreen extends StatelessWidget {
  const EmptyFavoritesScreen({
    super.key,
    required this.preview,
    required this.cart,
    required this.cartPage,
    required this.ordersPage,
    this.accountPage,
    required this.favoritesPage,
    required this.categoriesPage,
  });
  final bool preview;
  final DemoCart cart;
  final WidgetBuilder cartPage, ordersPage, favoritesPage, categoriesPage;
  final WidgetBuilder? accountPage;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return BloomStatusPage(
      preview: preview,
      title: bbCopy(context, 'المفضلة', 'Favorites'),
      heading: bbCopy(context, 'ما في مفضلة لسا', 'No favorites yet'),
      caption: bbCopy(
        context,
        'اضغط على القلب بجانب أي وجبة أو مطعم عشان تحفظه هون وترجعله بسرعة.',
        'Tap the heart next to any meal or restaurant to save it here for quick access.',
      ),
      captionWidth: 320,
      glyph: _glyph(context, 'emptyHeart'),
      backGlyph: p.dark
          ? bbCopy(context, _glyph(context, 'emptyBack'), 'orders-en-dark-back')
          : 'cart-back',
      bodyWash: !p.dark,
      washAtStart: !p.dark,
      illustrationDots: p.dark
          ? null
          : const [
              (158.0, 40.0, 10.0),
              (22.0, 58.0, 8.0),
              (28.0, 150.0, 12.0),
              (153.0, 150.0, 7.0),
            ],
      onBack: () =>
          Navigator.of(context)
              .pushReplacement(MaterialPageRoute<void>(builder: favoritesPage)),
      extra: Padding(
        padding: const EdgeInsets.only(top: 24),
        child: SizedBox(
          width: 240,
          height: 52,
          child: BloomAction(
            color: p.brand,
            radius: 26,
            onTap: () => showBloomPage(context, categoriesPage),
            child: Center(
              child: Text(
                bbCopy(context, 'اكتشف الوجبات', 'Discover meals'),
                style: bbText(16, p.background, weight: 700),
              ),
            ),
          ),
        ),
      ),
      footer: _FavoritesNav(
        cart: cart,
        preview: preview,
        cartPage: cartPage,
        ordersPage: ordersPage,
        accountPage: accountPage,
      ),
    );
  }
}

class _FavoritesNav extends StatelessWidget {
  const _FavoritesNav({
    required this.cart,
    required this.preview,
    required this.cartPage,
    required this.ordersPage,
    this.accountPage,
  });
  final DemoCart cart;
  final bool preview;
  final WidgetBuilder cartPage, ordersPage;
  final WidgetBuilder? accountPage;
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: cart,
    builder: (context, _) => BloomNav(
      active: BloomTab.account,
      activeWidth: BloomColors.of(context).dark ? 118 : 106,
      preview: preview,
      count: cart.count,
      onActive: () {
        final nav = Navigator.of(context);
        if (accountPage == null) {
          nav.maybePop();
        } else {
          nav.pushReplacement(MaterialPageRoute<void>(builder: accountPage!));
        }
      },
      onTab: (tab) {
        switch (tab) {
          case BloomTab.home:
            Navigator.of(context).popUntil((route) => route.isFirst);
          case BloomTab.cart:
            showBloomPage(context, cartPage);
          case BloomTab.orders:
            showBloomPage(context, ordersPage);
          case BloomTab.account:
            break;
        }
      },
    ),
  );
}

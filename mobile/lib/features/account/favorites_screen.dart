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

/// English Light and Dark source Favorites, Dark boards 365:2086 and 369:1827.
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
  });
  final bool preview;
  final DemoCart cart;
  final WidgetBuilder cartPage, ordersPage, restaurantPage, productPage;
  final WidgetBuilder? accountPage;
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
                  flipBack: p.dark && ar,
                  height: 64,
                  buttonSize: 44,
                  backRadius: 16,
                  titleSize: 20,
                  buttonShadow: bbShadow,
                ),
                if (p.dark)
                  const Padding(
                    padding: EdgeInsets.fromLTRB(20, 0, 20, 31),
                    child: _Search(),
                  ),
                Expanded(
                  child: ListView(
                    padding: EdgeInsets.only(
                      top: p.dark ? 0 : 6,
                      bottom: p.dark ? 116 : 32,
                    ),
                    children: [
                      if (!p.dark)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(20, 8, 20, 14),
                          child: Text(
                            'What are you craving?',
                            style: bbText(14, p.secondary, line: 20),
                          ),
                        ),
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
                          height: p.dark ? (i == 1 && !ar ? 220 : 200) : 218,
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
                                  rating: !p.dark && i == 1 && j == 2
                                      ? '4.8 (2,340)'
                                      : d.$3,
                                  amount: d.$4,
                                  photo: d.$5,
                                  width: p.dark ? d.$6 : 119,
                                  height: p.dark
                                      ? (i == 1 && j == 1 && !ar ? 220 : 200)
                                      : 218,
                                  burger: i == 1,
                                  onTap: () =>
                                      showBloomPage(context, productPage),
                                ),
                              );
                            },
                          ),
                        ),
                        SizedBox(height: p.dark ? 14 : 22),
                      ],
                    ],
                  ),
                ),
              ],
            ),
            if (p.dark)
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
        border: p.border,
        color: const Color(0xFF15181E),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 15),
          child: Row(
            spacing: 10,
            children: [
              BloomGlyph(_glyph(context, 'search'), size: 20),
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
        color: Color(p.dark ? 0xFF15181E : 0xFFF9FAFB),
        border: p.dark ? p.border : null,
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
                    if (p.dark)
                      BloomGlyph(
                        _glyph(context, burger ? 'burger' : 'chef'),
                        size: 26,
                      ),
                    Text(
                      burger ? (p.dark ? 'Burger Hub' : 'Burger') : 'Italiano',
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
                        if (p.dark)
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
                    if (!p.dark)
                      Text(
                        '4.8 (1,590) | 25 - 35 min',
                        style: bbText(12, p.secondary, line: 16),
                      )
                    else
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        alignment: AlignmentDirectional.centerStart,
                        child: Row(
                          spacing: 4,
                          children: [
                            BloomGlyph(_glyph(context, 'star'), size: 14),
                            Text(
                              burger ? '4.7 (2,340)' : '4.8 (1,590)',
                              textDirection: TextDirection.ltr,
                              style: bbText(12, p.secondary, line: 16),
                            ),
                            Text('  |  ', style: bbText(12, p.border)),
                            BloomGlyph(_glyph(context, 'clock'), size: 14),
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
              if (p.dark)
                Container(
                  width: 40,
                  height: 40,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: p.background,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: BloomGlyph(_glyph(context, 'chevron'), size: 18),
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
  });
  final String title, rating, photo;
  final int amount;
  final double width, height;
  final bool burger;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    return SizedBox(
      width: width,
      height: height,
      child: BloomAction(
        onTap: onTap,
        color: p.background,
        border: p.border,
        radius: 18,
        child: Padding(
          padding: const EdgeInsets.all(6),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: p.dark ? 6 : 4,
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
                      if (p.dark)
                        PositionedDirectional(
                          start: 8,
                          top: 6,
                          child: Container(
                            width: 30,
                            height: 30,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: p.background,
                              shape: BoxShape.circle,
                            ),
                            child: BloomGlyph(
                              _glyph(context, 'heart'),
                              size: 16,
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
                mainAxisAlignment: p.dark && burger
                    ? MainAxisAlignment.end
                    : MainAxisAlignment.start,
                spacing: 3,
                textDirection: p.dark && ar && burger
                    ? TextDirection.ltr
                    : null,
                children: [
                  if (p.dark)
                    BloomGlyph(
                      _glyph(
                        context,
                        ar && burger ? 'burgerDishStar' : 'dishStar',
                      ),
                      size: 13,
                    )
                  else
                    Text('★', style: bbText(12, p.secondary)),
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
                  Container(
                    width: p.dark ? 34 : 30,
                    height: 30,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: p.brand,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: p.dark
                        ? BloomGlyph(_glyph(context, 'cart'), size: 17)
                        : Text(
                            '+',
                            style: bbText(17, Colors.white, weight: 700),
                          ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Direct dark preview 338:5198 and 342:6223. Never deletes a saved item.
class EmptyFavoritesScreen extends StatelessWidget {
  const EmptyFavoritesScreen({
    super.key,
    required this.preview,
    required this.cart,
    required this.cartPage,
    required this.ordersPage,
    required this.accountPage,
    required this.favoritesPage,
    required this.categoriesPage,
  });
  final bool preview;
  final DemoCart cart;
  final WidgetBuilder cartPage,
      ordersPage,
      accountPage,
      favoritesPage,
      categoriesPage;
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
      backGlyph: bbCopy(
        context,
        _glyph(context, 'emptyBack'),
        'orders-en-dark-back',
      ),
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
      activeWidth: 118,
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

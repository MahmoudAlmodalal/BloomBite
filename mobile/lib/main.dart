import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import 'design/bloom_design.dart';
import 'design/bloom_page.dart';
import 'features/identity/customer_session.dart';
import 'features/identity/customer_screen.dart';
import 'features/delivery/destination_screen.dart';
import 'features/catalog/catalog_repository.dart';
import 'features/catalog/catalog_screens.dart';
import 'features/account/account_screen.dart';
import 'features/account/addresses_screen.dart';
import 'features/account/settings_screen.dart';
import 'features/account/help_screen.dart';
import 'features/account/payment_methods_screen.dart';
import 'features/account/favorites_screen.dart';
import 'features/commerce/restaurant_screen.dart';
import 'features/commerce/restaurant_info.dart';
import 'features/commerce/cart_screen.dart';
import 'features/commerce/live_cart.dart';
import 'features/commerce/live_cart_screen.dart';
import 'features/commerce/checkout_quote_screen.dart';
import 'features/commerce/checkout_screen.dart';
import 'features/commerce/checkout_result_screen.dart';
import 'features/commerce/coupons_screen.dart';
import 'features/commerce/demo_cart.dart';
import 'features/home/home_header.dart';
import 'features/commerce/product_screen.dart';
import 'features/discovery/categories_screen.dart';
import 'features/discovery/categories_repository.dart';
import 'features/discovery/discovery_repository.dart';
import 'features/discovery/no_results_screen.dart';
import 'features/discovery/offline_screen.dart';
import 'features/discovery/pizza_screen.dart';
import 'features/discovery/search_screen.dart';
import 'features/favorites/favorites_controller.dart';
import 'features/favorites/live_favorites_screen.dart';
import 'features/home/home_screen.dart';
import 'features/home/curated_picks.dart';
import 'features/home/featured_repository.dart';
import 'features/promotions/promotion_banners.dart';
import 'features/promotions/promotions_repository.dart';
import 'features/onboarding/onboarding.dart';
import 'features/onboarding/demo_auth_screen.dart';
import 'features/onboarding/home_loading.dart';
import 'features/onboarding/location_screen.dart';
import 'features/orders/customer_inbox.dart';
import 'features/orders/customer_inbox_screen.dart';
import 'features/orders/live_order_detail_screen.dart';
import 'features/orders/orders_screen.dart';
import 'features/orders/live_orders_screen.dart';
import 'features/orders/order_details_screen.dart';
import 'features/orders/tracking_screen.dart';
import 'features/orders/notifications_screen.dart';
import 'features/orders/rate_order_screen.dart';
import 'features/orders/order_status_screens.dart';

void main() => runApp(BloomBiteApp.fromLaunchUri(kIsWeb ? Uri.base : null));

class BloomBiteApp extends StatefulWidget {
  factory BloomBiteApp.fromLaunchUri(Uri? webUri) {
    final query = webUri?.queryParameters ?? const <String, String>{};
    const qa = bool.fromEnvironment('BB_QA_PREVIEWS');
    final board = qa ? query['screen'] : null;
    return BloomBiteApp(
      english: query['lang'] == 'en',
      dark: query['theme'] == 'dark',
      preview: board != null,
      previewBoard: board,
      session: board == null ? CustomerSession() : null,
      repository: board == null ? const HttpCatalogRepository() : null,
    );
  }

  const BloomBiteApp({
    super.key,
    this.english = false,
    this.dark = false,
    this.preview = false,
    this.previewBoard,
    this.repository,
    this.session,
    this.discoveryRepository,
    this.initialRoute,
  });
  final bool english, dark, preview;
  final String? previewBoard;
  final CatalogRepository? repository;
  final CustomerSession? session;
  final DiscoveryRepository? discoveryRepository;
  final String? initialRoute;

  @override
  State<BloomBiteApp> createState() => _BloomBiteAppState();
}

class _BloomBiteAppState extends State<BloomBiteApp>
    with WidgetsBindingObserver {
  bool _launchedPreviewBoard = false;
  late bool _english = widget.english;
  late DemoCart _cart = widget.session == null ? DemoCart() : DemoCart.empty();
  late final LiveCart? _live = widget.repository == null
      ? null
      : LiveCart(widget.repository!, session: widget.session);
  late final FavoritesController? _favorites = widget.session == null
      ? null
      : FavoritesController(session: widget.session!);

  Widget _liveCart(BuildContext context) => LiveCartScreen(
    cart: _live!,
    session: widget.session,
    onCheckout: () => Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (_) => CheckoutQuoteScreen(
          session: widget.session!,
          restaurantId: _live.lines.first.restaurantId,
          revision: _live.revision,
        ),
      ),
    ),
  );
  int _navigationRevision = 0;
  bool _signedIn = false;
  bool _shielded = false;
  int _resumeCheck = 0;
  var _messenger = GlobalKey<ScaffoldMessengerState>();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.session?.addListener(_onSession);
    widget.session?.restore();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) async {
    if (!_signedIn) return;
    final check = ++_resumeCheck;
    if (!_shielded) setState(() => _shielded = true);
    if (state != AppLifecycleState.resumed) return;
    await widget.session?.restore();
    if (mounted && check == _resumeCheck) setState(() => _shielded = false);
  }

  void _onSession() {
    final user = widget.session?.user;
    setState(() {
      if (user == null) {
        _shielded = false;
        _navigationRevision++;
        final old = _cart;
        _cart = DemoCart.empty();
        WidgetsBinding.instance.addPostFrameCallback((_) => old.dispose());
        PaintingBinding.instance.imageCache.clear();
        PaintingBinding.instance.imageCache.clearLiveImages();
        _messenger = GlobalKey<ScaffoldMessengerState>();
        if (widget.session?.closureConfirmed == true) {
          final message = _english
              ? 'Closure confirmed. You have been signed out of all workspaces.'
              : 'تم تأكيد الإغلاق وتسجيل خروجك من جميع مساحات العمل.';
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (!mounted || _signedIn) return;
            _messenger.currentState?.showSnackBar(
              SnackBar(content: Text(message), showCloseIcon: true),
            );
          });
        }
      }
      _signedIn = user != null;
      _english = user == null ? widget.english : user.language == 'en';
    });
  }

  int _listRevision = 0;

  Future<void> _toggleLanguage() async {
    if (!_signedIn) {
      setState(() => _english = !_english);
      return;
    }
    try {
      await widget.session!.save({'language': _english ? 'ar' : 'en'});
    } catch (_) {
      if (!mounted || !_signedIn) return;
      _messenger.currentState?.showSnackBar(
        SnackBar(
          content: Text(
            _english
                ? 'Could not save language. Try again.'
                : 'تعذّر حفظ اللغة. حاول مجددًا.',
          ),
        ),
      );
    }
  }

  Widget _liveOrdersRoute(CustomerSession session) => CustomerScreen(
    session: session,
    destination: (context) => LiveOrdersScreen(
      session: session,
      onOpenCart: () {
        _live?.reloadServer();
        showBloomPage(context, _liveCart);
      },
    ),
  );

  Widget _liveInboxRoute(
    CustomerSession session, {
    InboxFilter initialFilter = InboxFilter.all,
  }) => CustomerScreen(
    session: session,
    destination: (inboxContext) => CustomerInboxScreen(
      session: session,
      initialFilter: initialFilter,
      onTrackOrders: () => Navigator.of(inboxContext).pushNamed('/orders'),
      onOpenOrder: (orderId) => Navigator.of(
        inboxContext,
      ).pushNamed('/orders/${Uri.encodeComponent(orderId)}'),
    ),
  );

  Widget _liveOrderDetailRoute(CustomerSession session, String orderId) =>
      CustomerScreen(
        session: session,
        destination: (detailContext) => LiveOrderDetailScreen(
          session: session,
          orderId: orderId,
          onOpenCart: () {
            _live?.reloadServer();
            showBloomPage(detailContext, _liveCart);
          },
          onOrders: () => Navigator.of(detailContext).pushNamed('/orders'),
          onInbox: () => Navigator.of(detailContext).pushNamed('/inbox'),
        ),
      );

  Route<void>? _appRoute(RouteSettings settings) {
    final session = widget.session;
    if (session != null && !widget.preview) {
      final link = parseCustomerDeepLink(settings.name);
      if (link != null) {
        return MaterialPageRoute<void>(
          settings: settings,
          builder: (_) => switch (link) {
            InboxDeepLink(:final initialFilter) => _liveInboxRoute(
              session,
              initialFilter: initialFilter,
            ),
            OrdersListDeepLink() => _liveOrdersRoute(session),
            OrderDetailDeepLink(:final orderId) => _liveOrderDetailRoute(
              session,
              orderId,
            ),
            InvalidOrderDeepLink() => CustomerScreen(
              session: session,
              destination: (fallbackContext) => OrderLinkFallbackScreen(
                onOrders: () =>
                    Navigator.of(fallbackContext).pushNamed('/orders'),
                onInbox: () =>
                    Navigator.of(fallbackContext).pushNamed('/inbox'),
              ),
            ),
          },
        );
      }
    }
    return _catalogRoute(settings);
  }

  Route<void>? _catalogRoute(RouteSettings settings) {
    final repository = widget.repository;
    final path = Uri.tryParse(settings.name ?? '')?.pathSegments;
    if (repository == null || path == null) return null;
    if (settings.name == '/cart') {
      return MaterialPageRoute<void>(settings: settings, builder: _liveCart);
    }
    if (path.length == 3 && path.first == 'products') {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (_) => CatalogProductScreen(
          cart: _live!,
          repository: repository,
          restaurantId: path[1],
          itemId: path[2],
          onLanguage: _toggleLanguage,
        ),
      );
    }
    if (path.length != 2 || path.first != 'restaurants') return null;
    final route = MaterialPageRoute<void>(
      settings: settings,
      builder: (_) => CatalogScreen(
        repository: repository,
        session: widget.session,
        slug: path.last,
        onLanguage: _toggleLanguage,
      ),
    );
    route.popped.then((_) {
      if (mounted) setState(() => _listRevision++);
    });
    return route;
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.session?.removeListener(_onSession);
    _live?.dispose();
    _favorites?.dispose();
    widget.session?.dispose();
    _cart.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final session = widget.session;
    final preview = widget.preview, english = _english;
    final dark = session?.user == null
        ? widget.dark
        : session!.user!.theme == 'dark';
    final p = BloomColors(dark);
    Widget homeBuilder(BuildContext context) {
          late final WidgetBuilder product, restaurant, cancelled, tracking;
          final promotionsRepo = preview || widget.repository == null
              ? null
              : const HttpPromotionsRepository();
          Widget coupons(BuildContext _) => CouponsScreen(
            preview: preview,
            repository: promotionsRepo,
          );
          Widget payments(BuildContext _) =>
              PaymentMethodsScreen(preview: preview);
          Widget addresses(BuildContext _) => session == null
              ? AddressesScreen(preview: preview)
              : DestinationScreen(session: session);
          Widget checkout(BuildContext _) => CheckoutScreen(
            preview: preview,
            cart: _cart,
            onAddresses: addresses,
            repository: widget.repository,
            session: session,
          );
          Widget cart(BuildContext context) => _live != null
              ? _liveCart(context)
              : CartScreen(
                  cart: _cart,
                  preview: preview,
                  onCoupons: coupons,
                  onCheckout: session == null
                      ? checkout
                      : (_) => CustomerScreen(
                          session: session,
                          destination: checkout,
                        ),
                );
          Widget arabicLightLoading(BuildContext _) => WelcomeHomeLoading(
            preview: preview,
            offlinePage: (_) => OfflineScreen(preview: preview),
          );
          Widget signIn(BuildContext _) => DemoAuthScreen(
            scene: DemoAuthScene.signIn,
            preview: preview,
            arabicLightAuthLoading: !english && !dark
                ? arabicLightLoading
                : null,
          );
          Widget location(BuildContext _) => WelcomeLocation(
            preview: preview,
            addresses: addresses,
            signIn: signIn,
          );
          Widget slide(WelcomeStep step) {
            final last = step == WelcomeStep.delivery;
            final linkedIntro = english || !dark;
            return WelcomeSlide(
              preview: preview,
              step: step,
              onNext: last
                  ? location
                  : linkedIntro
                  ? (_) => slide(WelcomeStep.values[step.index + 1])
                  : null,
              onSkip: (last || linkedIntro) ? location : null,
            );
          }

          Widget splash(BuildContext _) => WelcomeSplash(
            preview: preview,
            arabicLight: !english && !dark,
            next: (_) => slide(WelcomeStep.restaurants),
          );
          late final WidgetBuilder account;
          Widget liveOrders() => _liveOrdersRoute(session!);
          Widget liveInbox() => _liveInboxRoute(session!);
          Widget help(BuildContext _) => HelpScreen(
            preview: preview,
            onCart: cart,
            onAddresses: addresses,
            onTracking: session != null
                ? (_) => liveOrders()
                : (_) => TrackingScreen(preview: preview),
          );
          Widget detailsPage({bool returnToTracking = false}) =>
              OrderDetailsScreen(
                preview: preview,
                cart: _cart,
                cartPage: cart,
                onHelp: help,
                returnToTracking: returnToTracking,
                onTracking: returnToTracking
                    ? null
                    : (_) => TrackingScreen(preview: preview, onHelp: help),
              );
          Widget details(BuildContext _) => detailsPage();
          tracking = (_) => TrackingScreen(
            preview: preview,
            onDetails: (_) => detailsPage(returnToTracking: true),
            onHelp: help,
          );
          Widget notifications(BuildContext _) => session != null && !preview
              ? liveInbox()
              : NotificationsScreen(
                  preview: preview,
                  onTracking: session == null ? tracking : null,
                  onLiveOrders: session != null ? (_) => liveOrders() : null,
                  onRating: (_) => RateOrderScreen(preview: preview),
                );
          late final WidgetBuilder emptyOrders;
          Widget orders({bool fromAccount = false}) {
            if (session != null) {
              return liveOrders();
            }
            return OrdersScreen(
              preview: preview,
              cart: _cart,
              cartPage: cart,
              onAccount: account,
              onDetails: details,
              onTracking: tracking,
              onNotifications: notifications,
              onCompleted: english && !dark ? emptyOrders : null,
              fromAccount: fromAccount,
            );
          }

          void addPopular(BuildContext context, DemoDish dish) {
            _cart.addPopular(dish);
            showBloomPage(context, cart);
          }

          late final Widget Function({bool direct}) emptyFavorites;
          Widget favorites({bool direct = false}) => FavoritesScreen(
            preview: preview,
            cart: _cart,
            cartPage: cart,
            ordersPage: (_) => orders(),
            onAddBurger: (pageContext) =>
                addPopular(pageContext, DemoDish.burger),
            productPage: product,
            accountPage: direct ? account : null,
          );
          Widget accountSettings(BuildContext _) => SettingsScreen(
            preview: preview,
            onSignOut: dark
                ? signIn
                : english
                ? (_) => WelcomeSplash(preview: preview, englishLogout: true)
                : splash,
            onApplyLanguage: dark
                ? null
                : (value) => setState(() => _english = value),
          );
          late final WidgetBuilder categories;
          Widget liveFavorites(BuildContext navContext) => LiveFavoritesScreen(
            controller: _favorites!,
            onSignIn: () => Navigator.of(navContext).push(
              MaterialPageRoute<void>(
                builder: (signInContext) => CustomerScreen(
                  session: session!,
                  onAuthenticated: () => Navigator.of(signInContext).pop(),
                ),
              ),
            ),
            onExplore: () => showBloomPage(navContext, categories),
          );
          account = session != null
              ? (_) => CustomerScreen(
                  session: session,
                  favoritesPage: _favorites == null ? null : liveFavorites,
                  inboxPage: preview ? null : (_) => liveInbox(),
                )
              : (_) => AccountScreen(
                  preview: preview,
                  cart: _cart,
                  cartPage: cart,
                  destinations: {
                    AccountSection.notifications: notifications,
                    AccountSection.orders: (_) => orders(fromAccount: true),
                    AccountSection.coupons: coupons,
                    AccountSection.favorites: (_) => favorites(),
                    AccountSection.payment: payments,
                    AccountSection.addresses: addresses,
                    AccountSection.support: help,
                    AccountSection.settings: accountSettings,
                  },
                );
          emptyOrders = (_) => EmptyOrdersScreen(
            preview: preview,
            cart: _cart,
            cartPage: cart,
            ordersPage: (_) => orders(),
            accountPage: account,
          );
          cancelled = (_) => OrderCancelledScreen(
            onHelp: help,
            preview: preview,
            ordersPage: (_) => orders(),
          );
          restaurant = (_) => RestaurantScreen(
            preview: preview,
            cart: _cart,
            onCart: cart,
            onReviews: (_) =>
                RestaurantInfoScreen(preview: preview, reviews: true),
            onAbout: (_) => RestaurantInfoScreen(preview: preview),
          );
          product = (pageContext) => ProductScreen(
            preview: preview,
            onAdd: (configuration) {
              _cart.addPizza(configuration);
              showBloomPage(pageContext, cart);
            },
          );
          Widget pizza(BuildContext _) => ListenableBuilder(
            listenable: _cart,
            builder: (context, _) => PizzaScreen(
              preview: preview,
              onProduct: product,
              onCart: cart,
              cartCount: _cart.count,
            ),
          );
          late final WidgetBuilder burger, pasta;
          categories = (BuildContext _) => CategoriesScreen(
            preview: preview,
            repository: widget.repository == null || preview
                ? null
                : const HttpCategoriesRepository(),
            session: session,
            onPizza: pizza,
            onBurger: burger,
            onPasta: pasta,
            onRestaurant: restaurant,
          );
          Widget empty(BuildContext _) =>
              NoResultsScreen(preview: preview, onCategories: categories);

          Widget search(
            BuildContext pageContext, {
            String initialQuery = '',
          }) => SearchScreen(
            preview: preview,
            onCategories: categories,
            initialQuery: initialQuery,
            onProduct: product,
            onRestaurant: restaurant,
            onQuickAdd: (dish) => addPopular(pageContext, dish),
            repository: widget.repository == null || preview
                ? null
                : widget.discoveryRepository ?? const HttpDiscoveryRepository(),
            session: session,
            favorites: preview ? null : _favorites,
            catalogRepository: preview ? null : widget.repository,
            liveCart: preview ? null : _live,
            onOpenFavorites: _favorites == null || preview
                ? null
                : (ctx) => Navigator.of(ctx)
                      .push(MaterialPageRoute<void>(builder: liveFavorites)),
            onRequireSignIn: session == null || preview
                ? null
                : (ctx) async {
                    await Navigator.of(ctx).push(
                      MaterialPageRoute<void>(
                        builder: (signInContext) => CustomerScreen(
                          session: session,
                          onAuthenticated: () =>
                              Navigator.of(signInContext).pop(),
                        ),
                      ),
                    );
                  },
          );
          burger = (context) =>
              search(context, initialQuery: bbCopy(context, 'برجر', 'burger'));
          pasta = (context) =>
              search(context, initialQuery: bbCopy(context, 'باستا', 'pasta'));
          emptyFavorites = ({bool direct = false}) => EmptyFavoritesScreen(
            preview: preview,
            cart: _cart,
            cartPage: cart,
            ordersPage: (_) => orders(),
            accountPage: direct ? account : null,
            favoritesPage: (_) => favorites(direct: direct),
            categoriesPage: categories,
          );
          final WidgetBuilder? welcomeBoard = !preview
              ? null
              : switch (widget.previewBoard) {
                  'home-loading' when english && !dark =>
                    (_) => WelcomeHomeLoading(
                      preview: preview,
                      offlinePage: (_) => OfflineScreen(preview: preview),
                    ),
                  'home-loading' when dark => (_) => WelcomeHomeLoading(
                    preview: preview,
                  ),
                  'home-loading' => arabicLightLoading,
                  'sign-in' => signIn,
                  'register' => (_) => DemoAuthScreen(
                    preview: preview,
                    scene: DemoAuthScene.register,
                    arabicLightAuthLoading: !english && !dark
                        ? arabicLightLoading
                        : null,
                  ),
                  'forgot-password' => (_) => DemoAuthScreen(
                    preview: preview,
                    scene: DemoAuthScene.forgot,
                    arabicLightAuthLoading: !english && !dark
                        ? arabicLightLoading
                        : null,
                  ),
                  'otp' => (_) => DemoAuthScreen(
                    preview: preview,
                    scene: DemoAuthScene.otp,
                    arabicLightAuthLoading: !english && !dark
                        ? arabicLightLoading
                        : null,
                  ),
                  'new-password' => (_) => DemoAuthScreen(
                    preview: preview,
                    scene: DemoAuthScene.newPassword,
                    arabicLightAuthLoading: !english && !dark
                        ? arabicLightLoading
                        : null,
                  ),
                  'welcome' => splash,
                  'onboarding-restaurants' => (_) => slide(
                    WelcomeStep.restaurants,
                  ),
                  'onboarding-customize' => (_) => slide(WelcomeStep.customize),
                  'onboarding-delivery' => (_) => slide(WelcomeStep.delivery),
                  'location' => location,
                  'location-out-of-coverage' => (_) => WelcomeLocation(
                    preview: preview,
                    outside: true,
                    addresses: addresses,
                  ),
                  _ => null,
                };
          final WidgetBuilder? previewBoard =
              welcomeBoard ??
              (!preview
                  ? null
                  : switch (widget.previewBoard) {
                      'offline' => (_) => OfflineScreen(preview: preview),
                      'favorites-empty' => (_) => emptyFavorites(direct: true),
                      'rate-order' => (_) => RateOrderScreen(preview: preview),
                      'categories' => categories,
                      'search' => search,
                      'no-results' => empty,
                      'pizza' => pizza,
                      'product' => product,
                      'restaurant' => restaurant,
                      'restaurant-about' => (_) => RestaurantInfoScreen(
                        preview: preview,
                      ),
                      'restaurant-reviews' => (_) => RestaurantInfoScreen(
                        preview: preview,
                        reviews: true,
                      ),
                      'cart' => cart,
                      'cart-empty' => (_) => CartScreen(
                        preview: preview,
                        cart: DemoCart.empty(),
                      ),
                      'checkout' => checkout,
                      'order-confirmed' => (_) => CheckoutResultScreen(
                        preview: preview,
                      ),
                      'orders' => (_) => orders(),
                      'order-details' => details,
                      'tracking' => tracking,
                      'notifications' => notifications,
                      'account' => account,
                      'edit-profile' => (_) => EditProfileScreen(
                        preview: preview,
                      ),
                      'favorites' => (_) => favorites(direct: true),
                      'addresses' => addresses,
                      'add-address' => (_) => AddressMapPreviewScreen(
                        preview: preview,
                      ),
                      'payment-methods' => payments,
                      'add-card' => (_) => PaymentCardPreviewScreen(
                        preview: preview,
                      ),
                      'coupons' => coupons,
                      'help' => help,
                      'settings' => accountSettings,
                      'language' => (_) => LanguageScreen(preview: preview),
                      'orders-empty' => emptyOrders,
                      'order-cancelled' => cancelled,
                      _ => null,
                    });
          if (previewBoard != null && !_launchedPreviewBoard) {
            _launchedPreviewBoard = true;
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (context.mounted) showBloomPage(context, previewBoard);
            });
          }
          return ListenableBuilder(
            listenable: _live ?? _cart,
            builder: (context, _) => HomeScreen(
              preview: preview,
              liveDelivery: session != null,
              banners: promotionsRepo == null
                  ? null
                  : PromotionBanners(
                      repository: promotionsRepo,
                      onOpenRestaurant: (slug) => Navigator.pushNamed(
                        context,
                        '/restaurants/$slug',
                      ),
                      onOpenProduct: (restaurantId, itemId) => Navigator.pushNamed(
                        context,
                        '/products/$restaurantId/$itemId',
                      ),
                    ),
              featured: widget.repository == null || preview || session == null
                  ? null
                  : ValueListenableBuilder(
                      valueListenable: session.destination,
                      builder: (context, point, _) => CuratedPicks(
                        repository: const HttpFeaturedRepository(),
                        latitude: point?.latitude,
                        longitude: point?.longitude,
                        onOpenRestaurant: (restaurant) => Navigator.pushNamed(
                          context,
                          '/restaurants/${restaurant.slug}',
                        ),
                        onOpenProduct: (dish) => Navigator.pushNamed(
                          context,
                          '/products/${dish.restaurantId}/${dish.id}',
                        ),
                      ),
                    ),
              onNotifications: () => showBloomPage(context, notifications),
              onSearch: () => showBloomPage(context, search),
              onResults: () => showBloomPage(context, pizza),
              onBurger: () => showBloomPage(context, burger),
              onPasta: () => showBloomPage(context, pasta),
              onCoupons: () => showBloomPage(context, coupons),
              onRestaurant: () => showBloomPage(context, restaurant),
              catalog: widget.repository == null
                  ? null
                  : RestaurantList(
                      key: ValueKey(_listRevision),
                      repository: widget.repository!,
                      onLanguage: _toggleLanguage,
                    ),
              onAddress: () => showBloomPage(context, addresses),
              onCategories: () => showBloomPage(context, categories),
              count: _live?.count ?? _cart.count,
              enabledTabs: {BloomTab.cart, BloomTab.orders, BloomTab.account},
              onTab: (tab) => showBloomPage(context, switch (tab) {
                BloomTab.account => account,
                BloomTab.orders => (_) => orders(),
                _ => cart,
              }),
              onCartAdd: (dish) => addPopular(context, dish),
            ),
          );
    }
    final candidateRoute =
        widget.initialRoute ??
        WidgetsBinding.instance.platformDispatcher.defaultRouteName;
    final deepInitial =
        _navigationRevision == 0 &&
            session != null &&
            !preview &&
            candidateRoute != '/' &&
            parseCustomerDeepLink(candidateRoute) != null
        ? candidateRoute
        : null;
    return MaterialApp(
      key: ValueKey(_navigationRevision),
      scaffoldMessengerKey: _messenger,
      title: 'BloomBite',
      onGenerateRoute: _appRoute,
      onGenerateInitialRoutes: deepInitial == null
          ? null
          : (route) {
              final homeRoute = MaterialPageRoute<void>(
                settings: const RouteSettings(name: '/'),
                builder: homeBuilder,
              );
              final deep = _appRoute(RouteSettings(name: route));
              return deep == null ? [homeRoute] : [homeRoute, deep];
            },
      initialRoute: deepInitial,
      debugShowCheckedModeBanner: false,
      builder: (context, child) => Stack(
        fit: StackFit.expand,
        children: [
          ExcludeFocus(
            excluding: _shielded,
            child: Offstage(offstage: _shielded, child: child),
          ),
          if (_shielded)
            const Scaffold(body: Center(child: CircularProgressIndicator())),
        ],
      ),
      supportedLocales: const [Locale('ar'), Locale('en')],
      locale: Locale(english ? 'en' : 'ar'),
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      theme: ThemeData(
        brightness: dark ? Brightness.dark : Brightness.light,
        fontFamily: 'Almarai',
        scaffoldBackgroundColor: p.background,
        colorScheme: ColorScheme.fromSeed(
          seedColor: p.brand,
          brightness: dark ? Brightness.dark : Brightness.light,
        ),
      ),
      home: deepInitial == null ? Builder(builder: homeBuilder) : null,
    );
  }
}

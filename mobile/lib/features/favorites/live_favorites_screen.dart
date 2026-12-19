import 'package:material_ui/material_ui.dart';

import '../discovery/discovery_repository.dart';
import 'favorites_controller.dart';

class LiveFavoritesScreen extends StatefulWidget {
  const LiveFavoritesScreen({
    super.key,
    required this.controller,
    this.onSignIn,
    this.onExplore,
  });

  final FavoritesController controller;
  final VoidCallback? onSignIn;
  final VoidCallback? onExplore;

  @override
  State<LiveFavoritesScreen> createState() => _LiveFavoritesScreenState();
}

class _LiveFavoritesScreenState extends State<LiveFavoritesScreen> {
  String copy(String en, String ar) =>
      Localizations.localeOf(context).languageCode == 'en' ? en : ar;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) widget.controller.load();
    });
  }

  @override
  Widget build(BuildContext context) {
    final en = Localizations.localeOf(context).languageCode == 'en';
    final controller = widget.controller;

    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        return Scaffold(
          appBar: AppBar(
            title: Text(copy('Favorites', 'المفضلة')),
            actions: [
              if (controller.authenticated)
                IconButton(
                  tooltip: copy('Refresh', 'تحديث'),
                  onPressed: controller.loading
                      ? null
                      : () => controller.load(),
                  icon: const Icon(Icons.refresh),
                ),
            ],
          ),
          body: SafeArea(
            child: RefreshIndicator(
              onRefresh: () => controller.load(),
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  if (controller.loading)
                    const LinearProgressIndicator()
                  else if (controller.hasError) ...[
                    Text(
                      copy(
                        'Could not load your favorites.',
                        'تعذّر تحميل المفضلة.',
                      ),
                    ),
                    const SizedBox(height: 8),
                    OutlinedButton(
                      onPressed: () => controller.load(),
                      child: Text(copy('Retry', 'إعادة المحاولة')),
                    ),
                  ] else if (!controller.authenticated) ...[
                    Text(
                      copy(
                        'Sign in to view and sync your saved restaurants and dishes.',
                        'سجّل الدخول لعرض ومزامنة المطاعم والأطباق المحفوظة.',
                      ),
                    ),
                    const SizedBox(height: 12),
                    if (widget.onSignIn != null)
                      FilledButton(
                        onPressed: widget.onSignIn,
                        child: Text(copy('Sign in', 'تسجيل الدخول')),
                      ),
                  ] else if (controller.items.isEmpty) ...[
                    Text(
                      copy(
                        'No saved restaurants or dishes yet.',
                        'لا توجد مطاعم أو أطباق محفوظة بعد.',
                      ),
                    ),
                    if (widget.onExplore != null) ...[
                      const SizedBox(height: 12),
                      OutlinedButton(
                        onPressed: widget.onExplore,
                        child: Text(
                          copy('Explore restaurants', 'استكشف المطاعم'),
                        ),
                      ),
                    ],
                  ] else
                    for (final entry in controller.items)
                      _entryCard(context, entry, en),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _entryCard(BuildContext context, FavoriteEntry entry, bool en) {
    final controller = widget.controller;
    final busy = controller.isBusy(entry.targetType, entry.targetId);
    final failure = controller.failureFor(entry.targetType, entry.targetId);
    final isRestaurant = entry.targetType == 'restaurant';
    final target = entry.target;

    return Card.outlined(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 6,
          children: [
            Row(
              children: [
                Chip(
                  label: Text(
                    isRestaurant
                        ? copy('Restaurant', 'مطعم')
                        : copy('Dish', 'طبق'),
                  ),
                ),
                const Spacer(),
                TextButton(
                  onPressed: busy
                      ? null
                      : () =>
                            controller.remove(entry.targetType, entry.targetId),
                  child: Text(copy('Remove', 'إزالة')),
                ),
              ],
            ),
            if (entry.available && target != null) ...[
              TextButton(
                onPressed: () => Navigator.pushNamed(context, switch (target) {
                  DiscoveryRestaurant(:final slug) => '/restaurants/$slug',
                  DiscoveryProduct(:final restaurantId, :final id) =>
                    '/products/$restaurantId/$id',
                }),
                child: Text(en ? target.name.en : target.name.ar),
              ),
              if (target is DiscoveryProduct)
                Text(en ? target.restaurantName.en : target.restaurantName.ar),
              Text(en ? target.description.en : target.description.ar),
              Wrap(
                spacing: 8,
                children: [
                  if (target is DiscoveryProduct)
                    Text('${target.price.amount} ${target.price.currency}'),
                  if (target is DiscoveryRestaurant)
                    Text(
                      target.paused
                          ? copy('Paused', 'متوقف مؤقتًا')
                          : target.open
                          ? copy('Open', 'مفتوح')
                          : copy('Closed', 'مغلق'),
                    ),
                  if (target is DiscoveryProduct && !target.inStock)
                    Text(copy('Sold out', 'نفدت الكمية')),
                ],
              ),
            ] else ...[
              Text(
                isRestaurant
                    ? copy('Unavailable restaurant', 'مطعم غير متوفر')
                    : copy('Unavailable dish', 'طبق غير متوفر'),
                style: Theme.of(context).textTheme.titleMedium,
              ),
              Text(
                copy(
                  'This item is currently hidden or unavailable. You can still remove it.',
                  'هذا العنصر مخفي أو غير متوفر حاليًا. لا يزال بإمكانك إزالته.',
                ),
              ),
            ],
            if (failure != null)
              Wrap(
                spacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    copy(
                      'Could not update favorite. Previous state restored.',
                      'تعذّر تحديث المفضلة. تمت استعادة الحالة السابقة.',
                    ),
                    style: Theme.of(context).textTheme.bodySmall
                        ?.copyWith(color: Theme.of(context).colorScheme.error),
                  ),
                  TextButton(
                    onPressed: busy
                        ? null
                        : () => controller.remove(
                            entry.targetType,
                            entry.targetId,
                          ),
                    child: Text(copy('Retry', 'إعادة المحاولة')),
                  ),
                  TextButton(
                    onPressed: () => controller.clearFailure(
                      entry.targetType,
                      entry.targetId,
                    ),
                    child: Text(copy('Dismiss', 'إغلاق')),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

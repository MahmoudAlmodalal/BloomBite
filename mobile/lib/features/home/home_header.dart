import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';

class HomeHeader extends StatelessWidget {
  const HomeHeader({
    super.key,
    required this.preview,
    this.onSearch,
    this.onCategories,
    this.onAddress,
    this.onNotifications,
  });

  final bool preview;
  final VoidCallback? onSearch;
  final VoidCallback? onCategories;
  final VoidCallback? onAddress;
  final VoidCallback? onNotifications;

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final search = bbCopy(
      context,
      'ابحث عن مطعم أو وجبة...',
      'Search for a restaurant or dish...',
    );
    return DecoratedBox(
      decoration: BoxDecoration(
        color: colors.background.withValues(
          alpha: !en && !colors.dark ? .9 : 1,
        ),
        border: Border(
          bottom: BorderSide(
            color: colors.dark ? colors.border : const Color(0xFFEDEDED),
          ),
        ),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (preview) const BloomPreviewStatus(),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 14),
            child: Column(
              children: [
                SizedBox(
                  height: 52,
                  child: Row(
                    children: [
                      Expanded(
                        child: Align(
                          alignment: AlignmentDirectional.centerStart,
                          child: BloomAction(
                            onTap: onAddress,
                            radius: 8,
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  bbCopy(context, 'التوصيل إلى', 'Deliver to'),
                                  style: bbText(14, colors.muted, line: 20),
                                ),
                                const SizedBox(height: 4),
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    BloomGlyph(
                                      'pin',
                                      size: 20,
                                      color: colors.brand,
                                    ),
                                    const SizedBox(width: 6),
                                    Flexible(
                                      child: Text(
                                        bbCopy(
                                          context,
                                          'البيت – حي الرمال، شارع الشهداء',
                                          'Home – Al Rimal, Al Shuhada St.',
                                        ),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: bbText(
                                          14,
                                          colors.text,
                                          weight: 700,
                                          line: 24,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    BloomGlyph(
                                      'down',
                                      size: 18,
                                      color: colors.text,
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      BloomAction(
                        onTap: onNotifications,
                        label: bbCopy(context, 'الإشعارات', 'Notifications'),
                        color: colors.background,
                        shadow: bbShadow,
                        child: SizedBox(
                          width: 52,
                          height: 52,
                          child: Stack(
                            alignment: Alignment.center,
                            children: [
                              BloomGlyph('bell', color: colors.text),
                              PositionedDirectional(
                                start: 12,
                                top: 11,
                                child: DecoratedBox(
                                  decoration: BoxDecoration(
                                    color: colors.brand,
                                    shape: BoxShape.circle,
                                    border: Border.all(
                                      color: colors.dark
                                          ? colors.border
                                          : colors.background,
                                      width: 2,
                                    ),
                                  ),
                                  child: const SizedBox.square(dimension: 10),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                SizedBox(
                  height: 54,
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Expanded(
                        child: BloomAction(
                          onTap: onSearch,
                          label: search,
                          color: colors.background,
                          border: colors.border,
                          shadow: bbShadow,
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 16),
                            child: Row(
                              children: [
                                BloomGlyph(
                                  'search',
                                  size: 22,
                                  color: colors.text,
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    search,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: bbText(14, colors.muted, line: 20),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      BloomAction(
                        onTap: onCategories,
                        label: bbCopy(
                          context,
                          'تصفّح الأصناف',
                          'Browse categories',
                        ),
                        color: colors.wash,
                        border: colors.border,
                        child: SizedBox(
                          width: 84,
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            spacing: 3,
                            children: [
                              BloomGlyph(
                                'grid',
                                size: 20,
                                color: colors.brandText,
                              ),
                              Text(
                                bbCopy(context, 'الأصناف', 'Categories'),
                                style: bbText(
                                  11,
                                  colors.text,
                                  weight: 700,
                                  line: 14,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

enum BloomTab { home, cart, orders, account }

class BloomNav extends StatelessWidget {
  const BloomNav({
    super.key,
    this.active = BloomTab.home,
    this.count = 0,
    required this.preview,
    this.onTab,
    this.onActive,
    this.activeWidth,
    this.enabledTabs,
  });

  final BloomTab active;
  final int count;
  final bool preview;
  final ValueChanged<BloomTab>? onTab;
  final VoidCallback? onActive;
  final double? activeWidth;
  final Set<BloomTab>? enabledTabs;

  String _name(BuildContext context, BloomTab tab) => switch (tab) {
    BloomTab.home => bbCopy(context, 'الرئيسية', 'Home'),
    BloomTab.cart => bbCopy(context, 'السلة', 'Cart'),
    BloomTab.orders => bbCopy(context, 'الطلبات', 'Orders'),
    BloomTab.account => bbCopy(context, 'حسابي', 'Account'),
  };

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final compact = MediaQuery.sizeOf(context).width <= 330;
    final desktop = MediaQuery.sizeOf(context).width >= 1024;
    final dock = DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          stops: const [0, .45, 1],
          colors: [
            colors.background.withValues(alpha: 0),
            colors.background.withValues(alpha: .92),
            colors.background,
          ],
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              height: 68,
              decoration: BoxDecoration(
                color: colors.background,
                border: Border.all(color: colors.border),
                borderRadius: BorderRadius.circular(28),
                boxShadow: bbShadow,
              ),
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: Row(
                children: [
                  for (final tab in BloomTab.values)
                    if (tab == active)
                      SizedBox(
                        width: compact
                            ? (en ? 84 : 90)
                            : activeWidth ?? (en ? 101 : 114),
                        height: 46,
                        child: BloomAction(
                          label: _name(context, tab),
                          selected: true,
                          onTap: onActive,
                          radius: 22,
                          color: colors.brand,
                          shadow: bbBrandShadow,
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              BloomGlyph(
                                tab.name,
                                size: 22,
                                color: colors.dark && tab != BloomTab.orders
                                    ? colors.border
                                    : Colors.white,
                              ),
                              SizedBox(width: compact ? 4 : 8),
                              Text(
                                _name(context, tab),
                                style: bbText(
                                  compact ? 12 : 14,
                                  Colors.white,
                                  weight: 700,
                                  line: 20,
                                ),
                              ),
                            ],
                          ),
                        ),
                      )
                    else
                      Expanded(
                        child: BloomAction(
                          label: tab == BloomTab.cart && count > 0
                              ? '${_name(context, tab)} ($count)'
                              : _name(context, tab),
                          onTap:
                              onTab == null ||
                                  !(enabledTabs?.contains(tab) ?? true)
                              ? null
                              : () => onTab!(tab),
                          radius: 16,
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Stack(
                                  clipBehavior: Clip.none,
                                  children: [
                                    BloomGlyph(tab.name, color: colors.muted),
                                    if (tab == BloomTab.cart && count > 0)
                                      PositionedDirectional(
                                        end: -8,
                                        top: -6,
                                        child: Container(
                                          constraints: const BoxConstraints(
                                            minWidth: 18,
                                            minHeight: 18,
                                          ),
                                          alignment: Alignment.center,
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 3,
                                          ),
                                          decoration: BoxDecoration(
                                            color: colors.brand,
                                            border: Border.all(
                                              color: colors.background,
                                              width: 2,
                                            ),
                                            borderRadius: BorderRadius.circular(
                                              9,
                                            ),
                                          ),
                                          child: Text(
                                            '$count',
                                            style: bbText(
                                              10,
                                              Colors.white,
                                              weight: 700,
                                              line: 12,
                                            ),
                                          ),
                                        ),
                                      ),
                                  ],
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  _name(context, tab),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: bbText(
                                    compact ? 11 : 12,
                                    colors.muted,
                                    line: 16,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                ],
              ),
            ),
            if (preview && !desktop)
              ExcludeSemantics(
                child: SizedBox(
                  height: 26,
                  child: Align(
                    alignment: Alignment.bottomCenter,
                    child: Container(
                      margin: const EdgeInsets.only(bottom: 7),
                      width: 134,
                      height: 5,
                      decoration: BoxDecoration(
                        color: colors.text,
                        borderRadius: BorderRadius.circular(3),
                      ),
                    ),
                  ),
                ),
              )
            else
              const SizedBox(height: 8),
          ],
        ),
      ),
    );
    return desktop
        ? Padding(
            padding: const EdgeInsets.only(bottom: 18),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 656),
                child: dock,
              ),
            ),
          )
        : dock;
  }
}

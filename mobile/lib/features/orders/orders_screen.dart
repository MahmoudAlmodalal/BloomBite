import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../commerce/cart_screen.dart';
import '../commerce/demo_cart.dart';
import '../home/home_header.dart';

const _all = [
  (
    id: '258741',
    status: 2,
    kind: 'italiano',
    logo: 'Italiano',
    en: 'Margherita Pizza, Pasta Alfredo',
    ar: 'بيتزا مارغريتا، باستا ألفريدو',
    dateEn: 'Dec 12, 08:24 PM',
    dateAr: '12 ديسمبر، 08:24 م',
    total: 52,
    photos: ['search/napoli.jpg', 'account/pasta-alfredo.jpg'],
  ),
  (
    id: '258630',
    status: 1,
    kind: 'burger',
    logo: 'Burger Hub',
    en: 'Classic Burger, French Fries',
    ar: 'برجر كلاسيك، بطاطا مقلية',
    dateEn: 'Dec 12, 07:50 PM',
    dateAr: '12 ديسمبر، 07:50 م',
    total: 39,
    photos: ['home/popular-burger.jpg', 'account/french-fries.jpg'],
  ),
  (
    id: '257980',
    status: 3,
    kind: 'pizza',
    logo: 'Pizza Hub',
    en: 'Pepperoni Pizza',
    ar: 'بيتزا بيبروني',
    dateEn: 'Dec 11, 08:10 PM',
    dateAr: '11 ديسمبر، 08:10 م',
    total: 48,
    photos: ['home/offer-pizza.jpg'],
  ),
  (
    id: '257441',
    status: 3,
    kind: 'home',
    logo: '',
    en: 'Homemade Veggie Pizza',
    ar: 'بيتزا خضار منزلية',
    dateEn: 'Dec 10, 06:30 PM',
    dateAr: '10 ديسمبر، 06:30 م',
    total: 95,
    photos: ['results/vegetable-pizza.jpg'],
  ),
];

typedef _Order = ({
  String id,
  int status,
  String kind,
  String logo,
  String en,
  String ar,
  String dateEn,
  String dateAr,
  int total,
  List<String> photos,
});

String ordersGlyph(BuildContext context, String name) {
  final p = BloomColors.of(context);
  final lang = bbCopy(context, 'ar', 'en');
  return 'orders-$lang-${p.dark || lang == 'ar' ? 'dark' : 'light'}-$name';
}

List<String> _labels(BuildContext context) => [
  bbCopy(context, 'الكل', 'All'),
  bbCopy(context, 'قيد التحضير', 'Preparing'),
  bbCopy(context, 'جاري التوصيل', 'Out for delivery'),
  bbCopy(context, 'مكتمل', 'Completed'),
];

/// Figma Orders 268:295, 357:4888, 338:4210 and 342:5096.
class OrdersScreen extends StatefulWidget {
  const OrdersScreen({
    super.key,
    required this.preview,
    required this.cart,
    required this.cartPage,
    this.onAccount,
    this.onDetails,
    this.onTracking,
    this.onNotifications,
    this.onCompleted,
    this.fromAccount = false,
  });
  final bool preview, fromAccount;
  final DemoCart cart;
  final WidgetBuilder cartPage;
  final WidgetBuilder? onAccount, onDetails, onTracking, onNotifications;
  final WidgetBuilder? onCompleted;
  @override
  State<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends State<OrdersScreen> {
  int _selected = 0;
  final _scroll = ScrollController();
  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final enLight = !p.dark && Directionality.of(context) == TextDirection.ltr;
    final items = _all.where(
      (order) => _selected == 0 || _selected == order.status,
    );
    return BloomPage(
      expansive: true,
      child: ScrollConfiguration(
        behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
        child: Stack(
          children: [
            Column(
              children: [
                _OrdersHeader(
                  preview: widget.preview,
                  onNotifications: widget.onNotifications,
                ),
                if (p.dark)
                  _OrderFilters(
                    selected: _selected,
                    onSelect: (i) {
                      if (_scroll.hasClients) {
                        _scroll.jumpTo(0);
                      }
                      setState(() => _selected = i);
                    },
                  ),
                Expanded(
                  child: ListView(
                    controller: _scroll,
                    padding: EdgeInsets.fromLTRB(
                      enLight ? 0 : 20,
                      p.dark ? 18 : (enLight ? 14 : 0),
                      enLight ? 0 : 20,
                      116,
                    ),
                    children: [
                      if (!p.dark) ...[
                        _OrderFilters(
                          selected: 0,
                          onCompleted: widget.onCompleted == null
                              ? null
                              : () =>
                                    showBloomPage(context, widget.onCompleted!),
                        ),
                        SizedBox(height: enLight ? 26 : 20),
                      ],
                      if (BloomPage.desktop(MediaQuery.sizeOf(context).width))
                        Padding(
                          padding: EdgeInsets.symmetric(
                            horizontal: enLight ? 20 : 0,
                          ),
                          child: LayoutBuilder(
                            builder: (context, constraints) {
                              const columns = 2;
                              return Wrap(
                                key: const ValueKey('desktop-order-grid'),
                                spacing: 16,
                                runSpacing: 16,
                                children: [
                                  for (final order in items)
                                    SizedBox(
                                      width:
                                          (constraints.maxWidth -
                                              16 * (columns - 1)) /
                                          columns,
                                      child: _OrderCard(
                                        order: order,
                                        onDetails: widget.onDetails,
                                        onTracking: widget.onTracking,
                                      ),
                                    ),
                                ],
                              );
                            },
                          ),
                        )
                      else
                        for (final order in items) ...[
                          Padding(
                            padding: EdgeInsets.symmetric(
                              horizontal: enLight ? 20 : 0,
                            ),
                            child: _OrderCard(
                              order: order,
                              onDetails: widget.onDetails,
                              onTracking: widget.onTracking,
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
              child: ListenableBuilder(
                listenable: widget.cart,
                builder: (context, _) => BloomNav(
                  active: BloomTab.orders,
                  activeWidth: 108,
                  count: widget.cart.count,
                  preview: widget.preview,
                  enabledTabs: {
                    BloomTab.home,
                    BloomTab.cart,
                    if (widget.onAccount != null) BloomTab.account,
                  },
                  onTab: (tab) {
                    final nav = Navigator.of(context);
                    switch (tab) {
                      case BloomTab.home:
                        nav.popUntil((route) => route.isFirst);
                      case BloomTab.cart:
                        showBloomPage(context, widget.cartPage);
                      case BloomTab.account:
                        if (widget.fromAccount) {
                          nav.maybePop();
                        } else if (widget.onAccount case final account?) {
                          nav.pushReplacement(
                            MaterialPageRoute<void>(builder: account),
                          );
                        }
                      case BloomTab.orders:
                        break;
                    }
                  },
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _OrdersHeader extends StatelessWidget {
  const _OrdersHeader({required this.preview, this.onNotifications});
  final bool preview;
  final WidgetBuilder? onNotifications;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Column(
      children: [
        if (preview) const BloomPreviewStatus(),
        SizedBox(
          height: p.dark ? 76 : 70,
          width: double.infinity,
          child: Stack(
            alignment: Alignment.topCenter,
            children: [
              Positioned(
                top: 17,
                child: Semantics(
                  header: true,
                  child: Text(
                    bbCopy(context, 'الطلبات', 'Orders'),
                    style: bbText(20, p.text, weight: 700, line: 28),
                  ),
                ),
              ),
              if (!p.dark)
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: 0,
                  child: Divider(height: 1, thickness: 1, color: p.border),
                ),
              PositionedDirectional(
                end: p.dark ? 16 : 15,
                top: p.dark ? 8 : 7,
                child: SizedBox.square(
                  dimension: 52,
                  child: BloomAction(
                    label: bbCopy(context, 'الإشعارات', 'Notifications'),
                    onTap: onNotifications == null
                        ? null
                        : () => showBloomPage(context, onNotifications!),
                    color: p.background,
                    radius: 16,
                    shadow: p.dark ? bbShadow : const [],
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        Center(
                          child: BloomGlyph(
                            p.dark ? ordersGlyph(context, 'bell') : 'bell',
                            size: 22,
                            color: p.text,
                          ),
                        ),
                        PositionedDirectional(
                          start: 13,
                          top: 12,
                          child: Container(
                            width: 9,
                            height: 9,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: p.brand,
                            ),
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
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
          child: Text(
            bbCopy(
              context,
              'طلبات للعرض فقط، وليست سجل طلباتك.',
              'Sample orders, not your order history.',
            ),
            textAlign: TextAlign.center,
            style: bbText(13, p.secondary, line: 18),
          ),
        ),
      ],
    );
  }
}

class _OrderFilters extends StatelessWidget {
  const _OrderFilters({
    required this.selected,
    this.onSelect,
    this.onCompleted,
  });
  final int selected;
  final ValueChanged<int>? onSelect;
  final VoidCallback? onCompleted;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final enLight = !p.dark && !ar;
    return SizedBox(
      height: p.dark ? 58 : (enLight ? 40 : 36),
      child: ListView.separated(
        padding: p.dark
            ? const EdgeInsetsDirectional.only(start: 14, end: 8)
            : enLight
            ? const EdgeInsetsDirectional.only(start: 15, end: 15)
            : EdgeInsets.zero,
        scrollDirection: Axis.horizontal,
        itemCount: 4,
        separatorBuilder: (_, _) => SizedBox(width: p.dark || ar ? 6 : 8),
        itemBuilder: (context, i) {
          final label = _labels(context)[i];
          final current = selected == i;
          return Center(
            child: SizedBox(
              height: p.dark
                  ? current
                        ? 40
                        : 42
                  : (enLight ? 40 : 36),
              width: ar ? [70.0, 113.0, 126.0, 86.0][i] : null,
              child: BloomAction(
                label: label,
                selected: current,
                color: current ? p.brand : p.background,
                border: current ? p.brand : p.border,
                radius: 99,
                onTap: onSelect != null
                    ? () => onSelect!(i)
                    : i == 3
                    ? onCompleted
                    : null,
                child: Padding(
                  padding: EdgeInsets.symmetric(horizontal: 10),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    mainAxisSize: MainAxisSize.min,
                    spacing: 4,
                    children: [
                      BloomGlyph(
                        'orders-${ar ? 'ar' : 'en'}-dark-${['all', 'filterChef', 'filterBike', 'filterComplete'][i]}',
                        size: 16,
                        color: current ? Colors.white : p.text,
                      ),
                      Text(
                        label,
                        style: bbText(
                          14,
                          current
                              ? Colors.white
                              : p.dark
                              ? p.text
                              : p.secondary,
                          weight: 700,
                          line: 20,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _OrderCard extends StatelessWidget {
  const _OrderCard({required this.order, this.onDetails, this.onTracking});
  final _Order order;
  final WidgetBuilder? onDetails, onTracking;
  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, constraints) =>
        _buildCard(context, constraints.maxWidth < 290),
  );

  Widget _buildCard(BuildContext context, bool compact) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final status = order.status;
    final amount = order.id == '257441' && (ar || !p.dark) ? 20 : order.total;
    final photos = order.photos;
    final note = status == 2
        ? bbCopy(context, 'لا يوجد موعد وصول مباشر', 'No live arrival estimate')
        : null;
    final ink = status == 1
        ? Color(p.dark ? 0xFFF5C46B : 0xFF92400E)
        : Color(p.dark ? 0xFF6EE7A0 : 0xFF15803D);
    final wash = status == 1
        ? Color(p.dark ? 0xFF2B2210 : 0xFFFFFBEB)
        : Color(p.dark ? 0xFF0F2A1C : 0xFFF0FDF4);
    final identity = Padding(
      padding: EdgeInsets.only(top: p.dark ? 6 : 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 4,
        children: [
          Text(
            '#${order.id}',
            textDirection: TextDirection.ltr,
            maxLines: 1,
            style: bbText(17, p.text, weight: 700, line: 22),
          ),
          Row(
            spacing: 4,
            children: [
              BloomGlyph(ordersGlyph(context, 'calendar'), size: 13),
              Expanded(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: AlignmentDirectional.centerStart,
                  child: Text(
                    ar ? order.dateAr : order.dateEn,
                    style: bbText(12, p.secondary, line: 16),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
    final badge = ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 158),
      child: Column(
        crossAxisAlignment: compact
            ? CrossAxisAlignment.start
            : CrossAxisAlignment.end,
        spacing: 4,
        children: [
          Container(
            height: 32,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              color: wash,
              borderRadius: BorderRadius.circular(99),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              spacing: 6,
              children: [
                BloomGlyph(
                  ordersGlyph(
                    context,
                    status == 1
                        ? 'chef'
                        : status == 2
                        ? 'bike'
                        : 'check',
                  ),
                  size: 15,
                  color: !p.dark && ar ? ink : null,
                ),
                Flexible(
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(
                      _labels(context)[status],
                      style: bbText(14, ink, weight: 700, line: 20),
                    ),
                  ),
                ),
              ],
            ),
          ),
          if (note != null)
            Text(
              note,
              textAlign: compact ? TextAlign.start : TextAlign.end,
              style: bbText(12, p.secondary, line: 16),
              maxLines: 2,
            ),
        ],
      ),
    );
    return Container(
      padding: EdgeInsets.all(p.dark ? 14 : 15),
      decoration: BoxDecoration(
        color: p.background,
        border: Border.all(color: p.dark ? p.border : const Color(0xFFF3F4F6)),
        borderRadius: BorderRadius.circular(22),
        boxShadow: p.dark ? null : bbShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 8,
            children: [
              _Logo(order: order),
              Expanded(child: identity),
              if (!compact) badge,
            ],
          ),
          if (compact)
            Align(alignment: AlignmentDirectional.centerStart, child: badge),
          Divider(height: 1, thickness: 1, color: p.border),
          LayoutBuilder(
            builder: (context, c) => Row(
              spacing: 10,
              children: [
                Row(
                  spacing: 6,
                  children: [
                    for (final photo in photos)
                      ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: Image.asset(
                          'assets/figma/$photo',
                          width: compact ? 31 : (c.maxWidth < 310 ? 43 : 56),
                          height: 50,
                          fit: BoxFit.cover,
                          excludeFromSemantics: true,
                        ),
                      ),
                  ],
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${photos.length} ${ar
                            ? 'صنف'
                            : photos.length == 1
                            ? 'item'
                            : 'items'}',
                        style: bbText(
                          compact ? 14 : 17,
                          p.text,
                          weight: 700,
                          line: 24,
                        ),
                      ),
                      Text(
                        ar ? order.ar : order.en,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: bbText(12, p.secondary, line: 16),
                      ),
                    ],
                  ),
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(
                      bbCopy(context, 'الإجمالي', 'Total'),
                      style: bbText(12, p.secondary, line: 16),
                    ),
                    if (p.dark)
                      CartAmount(amount, color: p.brandText, size: 19)
                    else
                      Row(
                        spacing: 3,
                        textDirection: ar
                            ? TextDirection.rtl
                            : TextDirection.ltr,
                        crossAxisAlignment: CrossAxisAlignment.baseline,
                        textBaseline: TextBaseline.alphabetic,
                        children: [
                          Text(
                            amount.toStringAsFixed(2),
                            style: bbText(
                              19,
                              p.brandText,
                              weight: 700,
                              line: 23,
                            ),
                          ),
                          Text(
                            '₪',
                            style: bbText(
                              14,
                              p.brandText,
                              weight: 700,
                              line: 20,
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
              ],
            ),
          ),
          if (status == 3)
            Text(
              bbCopy(
                context,
                'إعادة الطلب غير متاحة لهذه الوجبة التجريبية',
                'This demo item isn’t available to reorder',
              ),
              style: bbText(13, p.secondary, line: 18),
            ),
          if (order.id == '258741')
            Row(
              spacing: 10,
              children: [
                Expanded(
                  child: _Button(
                    label: bbCopy(context, 'معاينة التتبع', 'Preview tracking'),
                    icon: 'pin',
                    fill: p.brand,
                    ink: Colors.white,
                    destination: onTracking,
                  ),
                ),
                Expanded(
                  child: _Button(
                    label: bbCopy(context, 'تفاصيل الطلب', 'Order details'),
                    icon: 'chevron',
                    fill: p.dark
                        ? const Color(0xFF22262E)
                        : const Color(0xFFF3F4F6),
                    ink: p.text,
                    destination: onDetails,
                  ),
                ),
              ],
            ),
        ],
      ),
    );
  }
}

class _Logo extends StatelessWidget {
  const _Logo({required this.order});
  final _Order order;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final color = switch (order.kind) {
      'burger' => 0xFFF56B1F,
      'pizza' => 0xFFB2121A,
      'home' => 0xFFF5801F,
      _ => 0xFF8C141A,
    };
    final glyph = p.dark
        ? ordersGlyph(context, order.kind)
        : switch (order.kind) {
            'burger' => 'cart-burger',
            'home' || 'pizza' => 'orders-en-dark-${order.kind}',
            _ => 'cart-chef',
          };
    return Container(
      width: 52,
      height: 52,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: Color(color),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        spacing: 1,
        children: [
          BloomGlyph(glyph, size: 18, color: p.dark ? null : Colors.white),
          if (order.logo.isNotEmpty)
            Text(
              order.logo,
              style: bbText(
                order.kind == 'burger' ? 7 : 9,
                Colors.white,
                weight: 700,
                line: 11,
              ),
            ),
        ],
      ),
    );
  }
}

class _Button extends StatelessWidget {
  const _Button({
    required this.label,
    required this.icon,
    required this.fill,
    required this.ink,
    this.destination,
  });
  final String label, icon;
  final Color fill, ink;
  final WidgetBuilder? destination;
  @override
  Widget build(BuildContext context) => SizedBox(
    height: 44,
    child: BloomAction(
      color: fill,
      radius: 14,
      onTap: destination == null
          ? null
          : () => showBloomPage(context, destination!),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6),
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            spacing: 8,
            children: [
              Text(label, style: bbText(14, ink, weight: 700, line: 20)),
              BloomGlyph(
                ordersGlyph(context, icon),
                size: 16,
                color: ink,
                flip:
                    icon == 'chevron' &&
                    !BloomColors.of(context).dark &&
                    Directionality.of(context) == TextDirection.ltr,
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

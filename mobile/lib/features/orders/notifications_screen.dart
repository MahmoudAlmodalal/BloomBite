import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';

enum _Category { all, orders, offers, account }

enum _Destination { tracking, rating }

class _Example {
  const _Example(
    this.category,
    this.icon,
    this.arTitle,
    this.enTitle,
    this.arDescription,
    this.enDescription, [
    this.destination,
  ]);

  final _Category category;
  final IconData icon;
  final String arTitle, enTitle, arDescription, enDescription;
  final _Destination? destination;
}

const _examples = [
  _Example(
    _Category.orders,
    Icons.delivery_dining_outlined,
    'مثال لإشعار التوصيل',
    'Delivery update example',
    'اعرض طلبًا تجريبيًا على خريطة ثابتة.',
    'Preview a sample order on a static map.',
    _Destination.tracking,
  ),
  _Example(
    _Category.orders,
    Icons.receipt_long_outlined,
    'إيصال دفع تجريبي',
    'Sample payment receipt',
    'مثال لإيصال دفع عبر Apple Pay. لم يُخصم أي مبلغ.',
    'An example Apple Pay receipt. Nothing was charged.',
  ),
  _Example(
    _Category.orders,
    Icons.star_outline,
    'مثال لدعوة للتقييم',
    'Rating invitation example',
    'اعرض شاشة التقييم التجريبية. لن يُنشر أي تقييم.',
    'Preview the rating screen. No review will be posted.',
    _Destination.rating,
  ),
  _Example(
    _Category.offers,
    Icons.local_offer_outlined,
    'مثال لعرض مطعم',
    'Restaurant offer example',
    'مثال لإشعار خصم. لا يوجد رمز خصم صالح للاستخدام.',
    'An example discount alert. There is no code to redeem.',
  ),
  _Example(
    _Category.offers,
    Icons.delivery_dining_outlined,
    'مثال لعرض التوصيل',
    'Delivery offer example',
    'مثال لإشعار عن عرض توصيل، وليس عرضًا ساريًا.',
    'An example delivery promotion, not an active offer.',
  ),
  _Example(
    _Category.account,
    Icons.stars_outlined,
    'مثال لإشعار النقاط',
    'Points update example',
    'مثال لإشعار مكافأة. لم يتغيّر رصيد أي حساب.',
    'An example rewards alert. No account balance changed.',
  ),
  _Example(
    _Category.account,
    Icons.shield_outlined,
    'مثال لتنبيه تسجيل الدخول',
    'Sign-in alert example',
    'مثال لتنبيه أمان. لم يتم الوصول إلى حسابك.',
    'An example security alert. Your account was not accessed.',
  ),
];

String _categoryLabel(BuildContext context, _Category category) =>
    switch (category) {
      _Category.all => bbCopy(context, 'الكل', 'All'),
      _Category.orders => bbCopy(context, 'الطلبات', 'Orders'),
      _Category.offers => bbCopy(context, 'العروض', 'Offers'),
      _Category.account => bbCopy(context, 'الحساب', 'Account'),
    };

/// A local sample inbox. No notification permissions, inbox data, or read state.
class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({
    super.key,
    required this.preview,
    this.onTracking,
    this.onLiveOrders,
    this.onRating,
  });

  final bool preview;
  final WidgetBuilder? onTracking, onRating, onLiveOrders;

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  final _scroll = ScrollController();
  _Category _category = _Category.all;

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final selected = _examples.where(
      (example) => _category == _Category.all || _category == example.category,
    );
    return BloomPage(
      child: Column(
        children: [
          BloomPageTitle(
            title: bbCopy(context, 'الإشعارات', 'Notifications'),
            preview: widget.preview,
            backGlyph: 'cart-back',
            flipBack: Directionality.of(context) == TextDirection.rtl,
            reserveBackSpace: true,
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
            child: Column(
              spacing: 12,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                DecoratedBox(
                  decoration: BoxDecoration(
                    color: p.wash,
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Row(
                      spacing: 10,
                      children: [
                        Icon(Icons.info_outline, color: p.brandText, size: 20),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            spacing: 2,
                            children: [
                              Text(
                                bbCopy(
                                  context,
                                  'إشعارات تجريبية',
                                  'Sample notifications',
                                ),
                                style: bbText(
                                  15,
                                  p.text,
                                  weight: 700,
                                  line: 21,
                                ),
                              ),
                              Text(
                                bbCopy(
                                  context,
                                  'هذه أمثلة ثابتة، وليست تحديثات لحسابك.',
                                  'These are examples, not updates to your account.',
                                ),
                                style: bbText(13, p.secondary, line: 19),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                _CategoryFilters(
                  category: _category,
                  onSelect: (category) {
                    if (category == _category) return;
                    if (_scroll.hasClients) _scroll.jumpTo(0);
                    setState(() => _category = category);
                  },
                ),
              ],
            ),
          ),
          Expanded(
            child: ListView(
              controller: _scroll,
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
              children: [
                if (widget.onLiveOrders case final open?
                    when _category == _Category.all ||
                        _category == _Category.orders)
                  FilledButton(
                    onPressed: () => showBloomPage(context, open),
                    child: Text(
                      bbCopy(context, 'تتبّع طلباتي', 'Track my orders'),
                    ),
                  ),
                for (final example in selected.where(
                  (item) =>
                      widget.onLiveOrders == null ||
                      item.destination != _Destination.tracking,
                ))
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: _Notice(
                      example: example,
                      target: switch (example.destination) {
                        _Destination.tracking => widget.onTracking,
                        _Destination.rating => widget.onRating,
                        null => null,
                      },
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

class _CategoryFilters extends StatelessWidget {
  const _CategoryFilters({required this.category, required this.onSelect});
  final _Category category;
  final ValueChanged<_Category> onSelect;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Row(
      spacing: 6,
      children: [
        for (final item in _Category.values)
          Expanded(
            child: SizedBox(
              height: 44,
              child: BloomAction(
                label: _categoryLabel(context, item),
                selected: item == category,
                semanticContainer: true,
                onTap: () => onSelect(item),
                radius: 12,
                color: item == category ? p.wash : p.elevated,
                border: item == category ? p.brandText : p.border,
                child: Center(
                  child: Text(
                    _categoryLabel(context, item),
                    textAlign: TextAlign.center,
                    style: bbText(
                      12,
                      item == category ? p.brandText : p.text,
                      weight: 700,
                      line: 17,
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.example, required this.target});
  final _Example example;
  final WidgetBuilder? target;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final label = example.destination == _Destination.tracking
        ? bbCopy(context, 'معاينة التتبع', 'Preview tracking')
        : bbCopy(context, 'معاينة التقييم', 'Preview rating');
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: p.card,
        border: Border.all(color: p.border),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 12,
        children: [
          Container(
            height: 40,
            width: 40,
            decoration: BoxDecoration(
              color: p.elevated,
              borderRadius: BorderRadius.circular(12),
            ),
            child: Icon(example.icon, color: p.brandText, size: 20),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 4,
              children: [
                Semantics(
                  header: true,
                  child: Text(
                    bbCopy(context, example.arTitle, example.enTitle),
                    style: bbText(15, p.text, weight: 700, line: 21),
                  ),
                ),
                Text(
                  bbCopy(context, example.arDescription, example.enDescription),
                  style: bbText(13, p.secondary, line: 19),
                ),
                if (target != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 5),
                    child: BloomAction(
                      label: label,
                      semanticContainer: true,
                      onTap: () => showBloomPage(context, target!),
                      color: p.wash,
                      radius: 12,
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(minHeight: 44),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            spacing: 5,
                            children: [
                              Flexible(
                                child: Text(
                                  label,
                                  style: bbText(
                                    13,
                                    p.brandText,
                                    weight: 700,
                                    line: 18,
                                  ),
                                ),
                              ),
                              Icon(
                                Icons.chevron_right,
                                size: 17,
                                color: p.brandText,
                              ),
                            ],
                          ),
                        ),
                      ),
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

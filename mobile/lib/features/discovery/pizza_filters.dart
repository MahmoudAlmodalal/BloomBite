import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';

class PizzaFilterDraft {
  int sort = 0;
  int? price = 1;
  int rating = 0;
  List<bool> delivery = [true, false, false];

  void clear() {
    sort = 0;
    price = null;
    rating = 2;
    delivery = [false, false, false];
  }
}

/// Figma 338:485 / 357:2970 / 338:2812 / 342:3590.
class PizzaFilters extends StatefulWidget {
  const PizzaFilters({super.key, required this.draft});
  final PizzaFilterDraft draft;

  @override
  State<PizzaFilters> createState() => _PizzaFiltersState();
}

class _PizzaFiltersState extends State<PizzaFilters> {
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final sort = en
        ? [
            'Most ordered',
            'Top rated',
            'Fastest delivery',
            'Price: low to high',
          ]
        : [
            'الأكثر طلبًا',
            'الأعلى تقييمًا',
            'الأقرب وقت توصيل',
            'السعر: من الأقل للأعلى',
          ];
    final prices = en
        ? ['Under 25', '₪25–40', '₪40+']
        : ['أقل من 25', '25–40 ₪', '+40 ₪'];
    final ratings = ['+4.5 ★', '+4.0 ★', en ? 'All' : 'الكل'];
    final deliveries = en
        ? ['Free delivery', 'Offers & discounts', 'Home kitchens only']
        : ['توصيل مجاني', 'عروض وخصومات', 'أعمال بيت فقط'];
    final draft = widget.draft;
    final foreground = p.dark ? p.background : Colors.white;
    return SafeArea(
      top: false,
      child: ClipRRect(
        borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
        child: ColoredBox(
          color: p.background,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 698),
            child: ListView(
              shrinkWrap: true,
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 28),
              children: [
                Center(
                  child: Container(
                    width: 44,
                    height: 5,
                    decoration: BoxDecoration(
                      color: p.border,
                      borderRadius: BorderRadius.circular(99),
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Semantics(
                      header: true,
                      child: Text(
                        bbCopy(context, 'الفلترة والترتيب', 'Filter & Sort'),
                        style: bbText(20, p.text, weight: 700, line: 28),
                      ),
                    ),
                    BloomAction(
                      onTap: () => setState(draft.clear),
                      radius: 6,
                      child: Text(
                        bbCopy(context, 'مسح الكل', 'Clear all'),
                        style: bbText(14, p.brandText, weight: 700, line: 20),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                _title(bbCopy(context, 'ترتيب حسب', 'Sort by'), p),
                const SizedBox(height: 14),
                for (final (i, label) in sort.indexed) ...[
                  Semantics(
                    inMutuallyExclusiveGroup: true,
                    child: BloomAction(
                      label: label,
                      selected: draft.sort == i,
                      onTap: () => setState(() => draft.sort = i),
                      radius: 8,
                      child: SizedBox(
                        height: 32,
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(label, style: bbText(14, p.text, line: 20)),
                            Container(
                              width: 24,
                              height: 24,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: p.background,
                                border: Border.all(
                                  color: draft.sort == i ? p.brand : p.border,
                                  width: draft.sort == i ? 7 : 1,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  if (i != 3) const SizedBox(height: 14),
                ],
                Padding(
                  padding: const EdgeInsets.only(top: 14, bottom: 14),
                  child: Divider(height: 1, color: p.border),
                ),
                _title(bbCopy(context, 'نطاق السعر', 'Price range'), p),
                const SizedBox(height: 14),
                _chips(
                  prices,
                  draft.price,
                  p,
                  (index) => setState(() => draft.price = index),
                ),
                const SizedBox(height: 14),
                _title(bbCopy(context, 'التقييم', 'Rating'), p),
                const SizedBox(height: 14),
                _chips(
                  ratings,
                  draft.rating,
                  p,
                  (index) => setState(() => draft.rating = index),
                ),
                for (final (i, label) in deliveries.indexed) ...[
                  const SizedBox(height: 14),
                  Semantics(
                    toggled: draft.delivery[i],
                    child: BloomAction(
                      label: label,
                      onTap: () => setState(
                        () => draft.delivery[i] = !draft.delivery[i],
                      ),
                      radius: 8,
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(label, style: bbText(14, p.text, line: 20)),
                          Container(
                            width: 48,
                            height: 28,
                            padding: const EdgeInsets.symmetric(horizontal: 4),
                            alignment: draft.delivery[i]
                                ? AlignmentDirectional.centerEnd
                                : AlignmentDirectional.centerStart,
                            decoration: BoxDecoration(
                              color: draft.delivery[i] ? p.brand : p.border,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: Container(
                              width: 20,
                              height: 20,
                              decoration: BoxDecoration(
                                color: p.background,
                                shape: BoxShape.circle,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 14),
                Semantics(
                  hint: bbCopy(
                    context,
                    'إعدادات تجريبية محلية. لا تتغير النتائج.',
                    'Local demo settings. The sample results do not change.',
                  ),
                  child: SizedBox(
                    height: 52,
                    child: BloomAction(
                      onTap: () => Navigator.of(context).pop(true),
                      color: p.brand,
                      radius: 26,
                      child: Center(
                        child: Text(
                          bbCopy(context, 'عرض 12 نتيجة', 'Show 12 results'),
                          style: bbText(16, foreground, weight: 700, line: 22),
                        ),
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

  Widget _title(String label, BloomColors p) => Semantics(
    header: true,
    child: Text(label, style: bbText(17, p.text, weight: 700, line: 24)),
  );

  Widget _chips(
    List<String> labels,
    int? selected,
    BloomColors p,
    ValueChanged<int> select,
  ) => Wrap(
    spacing: 8,
    runSpacing: 8,
    children: [
      for (final (i, label) in labels.indexed)
        BloomAction(
          onTap: () => select(i),
          selected: i == selected,
          radius: 99,
          color: i == selected ? p.brand : p.background,
          border: i == selected ? p.brand : p.border,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 10),
            child: Text(
              label,
              style: bbText(
                14,
                i == selected ? (p.dark ? p.background : Colors.white) : p.text,
                weight: 700,
                line: 20,
              ),
            ),
          ),
        ),
    ],
  );
}

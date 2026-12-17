import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';

class PizzaFilterDraft {
  PizzaFilterDraft({
    this.sort = 0,
    this.price,
    this.rating = 2,
    this.homeKitchen = false,
  });
  int sort;
  int? price;
  int rating;
  bool homeKitchen;

  PizzaFilterDraft copy() => PizzaFilterDraft(
    sort: sort,
    price: price,
    rating: rating,
    homeKitchen: homeKitchen,
  );

  void clear() {
    sort = 0;
    price = null;
    rating = 2;
    homeKitchen = false;
  }
}

/// Figma 338:485 / 357:2970 / 338:2812 / 342:3590.
class PizzaFilters extends StatefulWidget {
  const PizzaFilters({
    super.key,
    required this.draft,
    required this.resultCount,
  });
  final PizzaFilterDraft draft;
  final int Function(PizzaFilterDraft) resultCount;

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
            'Default order',
            'Top rated',
            'Fastest delivery',
            'Price: low to high',
          ]
        : [
            'الترتيب الافتراضي',
            'الأعلى تقييمًا',
            'الأقرب وقت توصيل',
            'السعر: من الأقل للأعلى',
          ];
    final prices = en
        ? ['Under 25', '₪25–40', 'Over 40']
        : ['أقل من 25', '25–40 ₪', 'أكثر من 40'];
    final ratings = ['+4.5 ★', '+4.0 ★', en ? 'All' : 'الكل'];
    final draft = widget.draft;
    final count = widget.resultCount(draft);
    final foreground = p.dark ? p.background : Colors.white;
    return SafeArea(
      top: false,
      child: ClipRRect(
        borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
        child: Material(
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
                  (index) => setState(
                    () => draft.price = draft.price == index ? null : index,
                  ),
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
                const SizedBox(height: 14),
                SwitchListTile.adaptive(
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    bbCopy(context, 'أعمال بيت فقط', 'Home kitchens only'),
                    style: bbText(14, p.text, line: 20),
                  ),
                  value: draft.homeKitchen,
                  onChanged: (value) =>
                      setState(() => draft.homeKitchen = value),
                ),
                const SizedBox(height: 14),
                SizedBox(
                  height: 52,
                  child: BloomAction(
                    onTap: () => Navigator.of(context).pop(true),
                    color: p.brand,
                    radius: 26,
                    child: Center(
                      child: Text(
                        bbCopy(
                          context,
                          'عرض النتائج ($count)',
                          'Show results ($count)',
                        ),
                        style: bbText(16, foreground, weight: 700, line: 22),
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

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../../design/bloom_status.dart';

class NoResultsScreen extends StatelessWidget {
  const NoResultsScreen({
    super.key,
    required this.preview,
    required this.onCategories,
  });
  final bool preview;
  final WidgetBuilder onCategories;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final glyph = !en && p.dark ? 'dark-ar-no-results' : 'no-results';
    return BloomStatusPage(
      preview: preview,
      title: bbCopy(context, 'البحث', 'Search'),
      heading: bbCopy(
        context,
        'ما لقينا نتائج لـ "سوشي نباتي"',
        'No results for "vegan sushi"',
      ),
      caption: bbCopy(
        context,
        'جرّب كلمات ثانية أو اختر من الأصناف الأكثر طلبًا.',
        'Try different words or pick from popular categories.',
      ),
      glyph: '$glyph-empty',
      backGlyph: '$glyph-back',
      extra: Wrap(
        spacing: 8,
        runSpacing: 8,
        alignment: WrapAlignment.center,
        children: [
          for (final (index, label)
              in (en
                      ? ['Pizza', 'Burger', 'Shawarma']
                      : ['بيتزا', 'برجر', 'شاورما'])
                  .indexed)
            Container(
              height: 40,
              padding: const EdgeInsets.symmetric(horizontal: 14),
              constraints: BoxConstraints(
                minWidth: en
                    ? [67.0, 80.0, 103.0][index]
                    : [56.0, 59.0, 79.0][index],
              ),
              decoration: BoxDecoration(
                color: index == 0 ? p.brand : p.background,
                border: Border.all(color: index == 0 ? p.brand : p.border),
                borderRadius: BorderRadius.circular(99),
              ),
              child: Center(
                widthFactor: 1,
                child: Text(
                  label,
                  style: bbText(
                    14,
                    index == 0
                        ? (p.dark ? p.background : Colors.white)
                        : p.text,
                    weight: 700,
                    line: 20,
                  ),
                ),
              ),
            ),
        ],
      ),
      footer: Container(
        height: preview ? 96 : 66,
        decoration: BoxDecoration(
          gradient: p.dark
              ? const LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  stops: [0, .3],
                  colors: [Colors.transparent, Colors.white],
                )
              : null,
          color: p.dark ? null : Colors.white,
        ),
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
        child: Align(
          alignment: Alignment.topCenter,
          child: SizedBox(
            width: double.infinity,
            height: 54,
            child: BloomAction(
              color: p.brand,
              shadow: bbBrandShadow,
              onTap: () => showBloomPage(context, onCategories),
              child: Center(
                child: Text(
                  bbCopy(context, 'تصفّح كل الأصناف', 'Browse all categories'),
                  style: bbText(16, Colors.white, weight: 700, line: 22),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

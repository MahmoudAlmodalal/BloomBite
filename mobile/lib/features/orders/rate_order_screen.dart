import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';

String feedbackGlyph(BuildContext context, String name) =>
    'order-feedback-${bbCopy(context, 'ar', 'en')}-dark-$name';

/// Figma 337:438, 357:5475, 338:4718 and 342:5663. Read-only sample.
class RateOrderScreen extends StatelessWidget {
  const RateOrderScreen({super.key, required this.preview});
  final bool preview;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final wide = BloomPage.desktop(MediaQuery.sizeOf(context).width);
    final order = _RatingCard(
      icon: Icons.storefront_outlined,
      title: bbCopy(context, 'تقييم المطعم', 'Restaurant rating'),
      description: bbCopy(
        context,
        'إيطاليانو · الطلب التجريبي 258741',
        'Italiano · Sample order #258741',
      ),
      score: 4,
      note: bbCopy(
        context,
        'ملاحظة تجريبية: وصل الطعام ساخنًا وكان التغليف جيدًا.',
        'Sample note: The food arrived hot and was well packed.',
      ),
    );
    final delivery = _RatingCard(
      icon: Icons.delivery_dining_outlined,
      title: bbCopy(context, 'تقييم التوصيل', 'Delivery rating'),
      description: bbCopy(
        context,
        'تقييم توصيل للعرض فقط',
        'Delivery feedback example',
      ),
      score: 5,
      note: bbCopy(
        context,
        'هذا مثال فقط. لم يُقيّم أي مندوب.',
        'This is an example. No delivery rider was rated.',
      ),
    );
    final done = bbCopy(context, 'تم', 'Done');
    return BloomPage(
      expansive: true,
      child: Column(
        children: [
          BloomPageTitle(
            title: bbCopy(context, 'معاينة التقييم', 'Rating preview'),
            preview: preview,
            backGlyph: 'cart-back',
            flipBack: Directionality.of(context) == TextDirection.rtl,
            reserveBackSpace: true,
          ),
          Expanded(
            child: ListView(
              padding: EdgeInsets.fromLTRB(
                wide ? 24 : 16,
                4,
                wide ? 24 : 16,
                22,
              ),
              children: [
                DecoratedBox(
                  decoration: BoxDecoration(
                    color: p.wash,
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 10,
                      children: [
                        Icon(Icons.info_outline, color: p.brandText, size: 20),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            spacing: 3,
                            children: [
                              Text(
                                bbCopy(
                                  context,
                                  'تقييم تجريبي للعرض فقط',
                                  'Read-only rating example',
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
                                  'لا يمكنك إدخال تقييم هنا، ولن يُنشر أي تقييم.',
                                  'You can’t enter feedback here. No review will be posted.',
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
                const SizedBox(height: 14),
                if (wide)
                  Row(
                    key: const ValueKey('desktop-rating-columns'),
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 16,
                    children: [
                      Expanded(child: order),
                      Expanded(child: delivery),
                    ],
                  )
                else ...[
                  order,
                  const SizedBox(height: 12),
                  delivery,
                ],
              ],
            ),
          ),
          Padding(
            padding: EdgeInsets.fromLTRB(16, 8, 16, preview ? 22 : 12),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: SizedBox(
                  height: 48,
                  width: double.infinity,
                  child: BloomAction(
                    label: done,
                    semanticContainer: true,
                    color: p.wash,
                    border: p.brandText,
                    radius: 14,
                    onTap: () => Navigator.of(context).maybePop(),
                    child: Center(
                      child: Text(
                        done,
                        style: bbText(15, p.brandText, weight: 700, line: 20),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _RatingCard extends StatelessWidget {
  const _RatingCard({
    required this.icon,
    required this.title,
    required this.description,
    required this.score,
    required this.note,
  });
  final IconData icon;
  final String title, description, note;
  final int score;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final count = score == 4 ? '٤' : '٥';
    final stars = bbCopy(context, '$count من ٥ نجوم', '$score out of 5 stars');
    return DecoratedBox(
      decoration: BoxDecoration(
        color: p.card,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: p.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 12,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 10,
              children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(
                    color: p.wash,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Icon(icon, color: p.brandText, size: 21),
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 2,
                    children: [
                      Semantics(
                        header: true,
                        child: Text(
                          title,
                          style: bbText(16, p.text, weight: 700, line: 22),
                        ),
                      ),
                      Text(
                        description,
                        style: bbText(13, p.secondary, line: 19),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            Wrap(
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 9,
              runSpacing: 4,
              children: [
                ExcludeSemantics(
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    spacing: 2,
                    children: [
                      for (var i = 0; i < 5; i++)
                        Icon(
                          i < score
                              ? Icons.star_rounded
                              : Icons.star_outline_rounded,
                          size: 19,
                          color: i < score ? p.brandText : p.secondary,
                        ),
                    ],
                  ),
                ),
                Text(stars, style: bbText(13, p.text, weight: 700, line: 19)),
              ],
            ),
            Divider(height: 1, color: p.border),
            Text(note, style: bbText(13, p.secondary, line: 20)),
          ],
        ),
      ),
    );
  }
}

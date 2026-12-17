import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import 'account_shell.dart';

class HelpScreen extends StatefulWidget {
  const HelpScreen({
    super.key,
    required this.preview,
    this.onCart,
    this.onAddresses,
    this.onTracking,
  });

  final bool preview;
  final WidgetBuilder? onCart, onAddresses, onTracking;

  @override
  State<HelpScreen> createState() => _HelpScreenState();
}

class _HelpScreenState extends State<HelpScreen> {
  int? _open = 0;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final faqs = [
      (
        question: bbCopy(
          context,
          'هل يمكنني الطلب أو الدفع؟',
          'Can I place an order or pay?',
        ),
        answer: bbCopy(
          context,
          'يمكنك إضافة أطباق تجريبية إلى السلة وتجربة الدفع. لن يُرسل طلب ولن يُخصم أي مبلغ.',
          'You can add sample dishes to your cart and try checkout. No order is sent and no money is charged.',
        ),
        link: bbCopy(context, 'افتح السلة التجريبية', 'Open demo cart'),
        page: widget.onCart,
      ),
      (
        question: bbCopy(
          context,
          'هل التتبّع مباشر؟',
          'Is order tracking live?',
        ),
        answer: bbCopy(
          context,
          'لا. الخريطة والحالة أمثلة للعرض وليستا مرتبطتين بمندوب أو بطلب حقيقي.',
          'No. The map and status are examples, not updates from a driver or a real order.',
        ),
        link: bbCopy(context, 'عرض مثال للتتبّع', 'View sample tracking'),
        page: widget.onTracking,
      ),
      (
        question: bbCopy(
          context,
          'هل يمكنني حفظ عنوان؟',
          'Can I save an address?',
        ),
        answer: bbCopy(
          context,
          'العناوين للمعاينة فقط. لا يمكنك اختيارها أو تعديلها ولا يتم استخدام موقعك.',
          'Addresses are read-only samples. You can’t choose or edit them, and the demo doesn’t use your location.',
        ),
        link: bbCopy(context, 'عرض عناوين تجريبية', 'View sample addresses'),
        page: widget.onAddresses,
      ),
      (
        question: bbCopy(
          context,
          'هل توجد إلغاءات أو مبالغ مستردة؟',
          'Can I cancel an order or get a refund?',
        ),
        answer: bbCopy(
          context,
          'لا توجد طلبات أو دفعات حقيقية، لذلك لا يوجد شيء لإلغائه أو استرداده.',
          'There are no real orders or payments, so there is nothing to cancel or refund.',
        ),
        link: '',
        page: null,
      ),
    ];
    return AccountShell(
      preview: widget.preview,
      title: bbCopy(context, 'المساعدة والدعم', 'Help & support'),
      reserveTitleSpace: true,
      topPadding: 16,
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: p.wash,
            borderRadius: BorderRadius.circular(18),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 6,
            children: [
              Text(
                bbCopy(
                  context,
                  'مساعدة النسخة التجريبية',
                  'BloomBite demo help',
                ),
                style: bbText(16, p.text, weight: 800, line: 22),
              ),
              Text(
                bbCopy(
                  context,
                  'تعرّف على ما يمكنك تجربته. لا تتوفر مكالمات أو دردشة مباشرة في هذه النسخة.',
                  'See what you can try. Live chat and calls aren’t available in this demo.',
                ),
                style: bbText(14, p.secondary, line: 20),
              ),
            ],
          ),
        ),
        const SizedBox(height: 18),
        Semantics(
          header: true,
          child: Text(
            bbCopy(context, 'الأسئلة الشائعة', 'FAQs'),
            style: bbText(17, p.text, weight: 800, line: 24),
          ),
        ),
        const SizedBox(height: 8),
        for (final (index, faq) in faqs.indexed) ...[
          _FaqCard(
            question: faq.question,
            answer: faq.answer,
            link: faq.link,
            expanded: _open == index,
            onToggle: () =>
                setState(() => _open = _open == index ? null : index),
            onOpen: faq.page == null
                ? null
                : () => showBloomPage(context, faq.page!),
          ),
          const SizedBox(height: 10),
        ],
      ],
    );
  }
}

class _FaqCard extends StatelessWidget {
  const _FaqCard({
    required this.question,
    required this.answer,
    required this.link,
    required this.expanded,
    required this.onToggle,
    this.onOpen,
  });

  final String question, answer, link;
  final bool expanded;
  final VoidCallback onToggle;
  final VoidCallback? onOpen;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: p.card,
        border: Border.all(color: p.border),
        borderRadius: BorderRadius.circular(18),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          BloomAction(
            label: question,
            expanded: expanded,
            onTap: onToggle,
            radius: 18,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
              child: Row(
                spacing: 10,
                children: [
                  Expanded(
                    child: Text(
                      question,
                      style: bbText(15, p.text, weight: 700, line: 22),
                    ),
                  ),
                  Transform.rotate(
                    angle: expanded ? math.pi : 0,
                    child: BloomGlyph(
                      'help-en-dark-down',
                      size: 18,
                      color: p.brandText,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (expanded)
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 0, 14, 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 10,
                children: [
                  Semantics(
                    container: true,
                    child: Text(
                      answer,
                      style: bbText(14, p.secondary, line: 20),
                    ),
                  ),
                  if (onOpen != null)
                    BloomAction(
                      label: link,
                      semanticContainer: true,
                      onTap: onOpen,
                      color: p.wash,
                      radius: 12,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 13,
                          vertical: 12,
                        ),
                        child: Text(
                          link,
                          style: bbText(14, p.text, weight: 700, line: 20),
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

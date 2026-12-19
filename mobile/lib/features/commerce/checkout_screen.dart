import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../../design/bloom_status.dart';
import '../account/demo_addresses.dart';
import '../catalog/catalog_repository.dart';
import '../delivery/checkout_delivery.dart';
import '../identity/customer_session.dart';
import 'cart_screen.dart';
import 'cart_shell.dart';
import 'demo_cart.dart';
import 'checkout_result_screen.dart';

enum _Method { card, apple, cash }

Widget _glyph(BuildContext context, String name, double size, [Color? color]) {
  final p = BloomColors.of(context);
  final arDark = p.dark && Directionality.of(context) == TextDirection.rtl;
  return BloomGlyph(
    'checkout${arDark ? '-dark-ar' : ''}-$name',
    size: size,
    color: color,
  );
}

class CheckoutScreen extends StatefulWidget {
  const CheckoutScreen({
    super.key,
    required this.preview,
    required this.cart,
    this.onAddresses,
    this.session,
    this.repository,
  });
  final bool preview;
  final DemoCart cart;
  final WidgetBuilder? onAddresses;
  final CustomerSession? session;
  final CatalogRepository? repository;

  @override
  State<CheckoutScreen> createState() => _CheckoutScreenState();
}

class _CheckoutScreenState extends State<CheckoutScreen> {
  var _method = _Method.card;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return ListenableBuilder(
      listenable: widget.cart,
      builder: (context, _) => CartShell(
        preview: widget.preview,
        title: bbCopy(context, 'الدفع', 'Payment'),
        step: 2,
        action: bbCopy(context, 'محاكاة الدفع', 'Simulate checkout'),
        trailingAction: _glyph(context, 'shield', 20),
        onAction: widget.cart.items.isEmpty
            ? null
            : () => showBloomPage(
                context,
                (_) => _method == _Method.apple
                    ? _PaymentFailed(preview: widget.preview)
                    : CheckoutResultScreen(
                        preview: widget.preview,
                        fromPayment: true,
                      ),
              ),
        children: [
          if (widget.session case final session?)
            CheckoutDelivery(session: session, repository: widget.repository)
          else
            _Address(
              p: p,
              onTap: widget.onAddresses == null
                  ? null
                  : () => showBloomPage(context, widget.onAddresses!),
            ),
          _DeliveryTime(p: p),
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 10,
            children: [
              _Heading(
                glyph: 'card',
                text: bbCopy(context, 'طريقة الدفع', 'Payment method'),
              ),
              for (final item in _Method.values)
                _PaymentChoice(
                  method: item,
                  selected: _method == item,
                  onTap: () => setState(() => _method = item),
                ),
            ],
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 12,
            children: [
              CartSummary(cart: widget.cart),
              Text(
                bbCopy(
                  context,
                  'طلب تجريبي فقط. لن يتم إرسال طلب أو خصم أي مبلغ.',
                  'Demo only. No order will be placed and you won’t be charged.',
                ),
                style: bbText(13, p.secondary, line: 20),
                textAlign: TextAlign.center,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Heading extends StatelessWidget {
  const _Heading({required this.glyph, required this.text});
  final String glyph, text;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Semantics(
      header: true,
      child: Row(
        spacing: 8,
        children: [
          _glyph(context, glyph, 20, p.brand),
          Flexible(
            child: Text(text, style: bbText(17, p.text, weight: 700, line: 24)),
          ),
        ],
      ),
    );
  }
}

class _Address extends StatelessWidget {
  const _Address({required this.p, this.onTap});
  final BloomColors p;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) {
    final address = DemoAddress.home.shortLabel(context);
    return Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        spacing: 12,
        children: [
          _Heading(
            glyph: 'pin',
            text: bbCopy(
              context,
              'عنوان توصيل تجريبي',
              'Sample delivery address',
            ),
          ),
          _link(
            address,
            Container(
              height: 50,
              padding: const EdgeInsets.symmetric(horizontal: 14),
              decoration: BoxDecoration(
                border: Border.all(
                  color: p.dark ? p.border : const Color(0xFFF3F4F6),
                ),
                borderRadius: BorderRadius.circular(20),
              ),
              child: Row(
                spacing: 10,
                children: [
                  _glyph(context, 'address', 18, p.dark ? p.text : null),
                  Expanded(
                    child: Text(
                      address,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: bbText(14, p.text, weight: 700, line: 20),
                    ),
                  ),
                  if (onTap != null)
                    BloomGlyph(
                      cartGlyph(context, 'chevron'),
                      size: 18,
                      color: p.text,
                      flip: Directionality.of(context) == TextDirection.ltr,
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _link(String label, Widget child) => onTap == null
      ? child
      : Semantics(
          container: true,
          child: BloomAction(onTap: onTap, label: label, child: child),
        );
}

class _DeliveryTime extends StatelessWidget {
  const _DeliveryTime({required this.p});
  final BloomColors p;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(14),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 12,
      children: [
        _Heading(
          glyph: 'clock',
          text: bbCopy(context, 'وقت التوصيل المتوقع', 'Estimated delivery'),
        ),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: p.wash,
            border: Border.all(color: p.border),
            borderRadius: BorderRadius.circular(18),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 3,
            children: [
              Text(
                bbCopy(context, '\u206625–35\u2069 دقيقة', '25–35 min'),
                style: bbText(16, p.text, weight: 800, line: 22),
              ),
              Text(
                bbCopy(context, 'تقدير تجريبي فقط', 'Sample estimate only'),
                style: bbText(13, p.secondary, line: 18),
              ),
            ],
          ),
        ),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 8,
          children: [
            Icon(Icons.event_busy_outlined, size: 17, color: p.secondary),
            Expanded(
              child: Text(
                bbCopy(
                  context,
                  'تحديد موعد التوصيل غير متاح في النسخة التجريبية.',
                  'Scheduling isn’t available in this demo.',
                ),
                style: bbText(13, p.secondary, line: 18),
              ),
            ),
          ],
        ),
      ],
    ),
  );
}

class _PaymentChoice extends StatelessWidget {
  const _PaymentChoice({
    required this.method,
    required this.selected,
    this.onTap,
  });
  final _Method method;
  final bool selected;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final label = switch (method) {
      _Method.card => bbCopy(context, 'البطاقة البنكية', 'Bank card'),
      _Method.cash => bbCopy(context, 'الدفع عند الاستلام', 'Cash on delivery'),
      _Method.apple => 'Apple Pay',
    };
    return SizedBox(
      height: switch (method) {
        _Method.card => 53,
        _Method.apple => 52,
        _Method.cash => 54,
      },
      child: BloomAction(
        label: label,
        selected: selected,
        onTap: onTap,
        color: selected ? p.wash : p.background,
        border: selected ? const Color(0xFFFFBCB7) : p.border,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Row(
            spacing: 12,
            children: [
              Container(
                width: 22,
                height: 22,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: p.background,
                  border: Border.all(
                    color: selected ? p.brand : p.border,
                    width: selected ? 6 : 1,
                  ),
                ),
              ),
              Expanded(
                child: Text(
                  label,
                  style: bbText(14, p.text, weight: 700, line: 20),
                ),
              ),
              switch (method) {
                _Method.card => _CardMarks(p: p),
                _Method.apple => Text(
                  'Pay',
                  style: bbText(16, p.text, weight: 700, line: 19),
                ),
                _Method.cash => _glyph(
                  context,
                  'cash',
                  24,
                  p.dark ? p.text : null,
                ),
              },
            ],
          ),
        ),
      ),
    );
  }
}

class _CardMarks extends StatelessWidget {
  const _CardMarks({required this.p});
  final BloomColors p;
  @override
  Widget build(BuildContext context) => Row(
    textDirection: Directionality.of(context) == TextDirection.ltr
        ? TextDirection.rtl
        : TextDirection.ltr,
    spacing: 8,
    children: [
      Text(
        'VISA',
        style: bbText(
          16,
          p.dark ? p.text : const Color(0xFF1A1F70),
          weight: 700,
          line: 19,
        ),
      ),
      SizedBox(
        width: 30,
        height: 18,
        child: Stack(
          children: [
            for (final (x, color) in [
              (0.0, const Color(0xFFEB001C)),
              (12.0, const Color(0xFFF79E1A)),
            ])
              Positioned(
                left: x,
                child: Container(
                  width: 18,
                  height: 18,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: color,
                  ),
                ),
              ),
          ],
        ),
      ),
    ],
  );
}

class _PaymentFailed extends StatelessWidget {
  const _PaymentFailed({required this.preview});
  final bool preview;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arDark = p.dark && Directionality.of(context) == TextDirection.rtl;
    final prefix = arDark ? 'checkout-dark-ar' : 'payment-failed';
    return BloomStatusPage(
      preview: preview,
      title: bbCopy(context, 'الدفع', 'Payment'),
      heading: bbCopy(
        context,
        'محاكاة تعذّر الدفع',
        'Simulated payment failure',
      ),
      caption: bbCopy(
        context,
        'هذه محاكاة لتعذّر الدفع عبر Apple Pay. لم يُخصم أي مبلغ. اختر البطاقة أو الدفع عند الاستلام لمتابعة التجربة.',
        'This demo simulates an Apple Pay failure. Nothing was charged. Choose bank card or cash on delivery to continue the simulation.',
      ),
      glyph: '$prefix-alert',
      backGlyph: '$prefix-back',
      indicatorColor: p.dark
          ? const Color(0xFFFF8A80)
          : const Color(0xFFB91C1C),
      illustrationWash: p.dark
          ? const Color(0xFF2E1517)
          : const Color(0xFFFEF2F2),
      footer: Container(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
        height: preview ? 96 : 76,
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [
              p.background.withValues(alpha: 0),
              p.background,
              p.background,
            ],
            stops: const [0, .3, 1],
          ),
        ),
        child: Align(
          alignment: Alignment.topCenter,
          child: SizedBox(
            height: 54,
            width: double.infinity,
            child: BloomAction(
              color: p.brand,
              shadow: bbBrandShadow,
              onTap: () => Navigator.of(context).maybePop(),
              child: Center(
                child: Text(
                  bbCopy(context, 'تغيير طريقة الدفع', 'Change payment method'),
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

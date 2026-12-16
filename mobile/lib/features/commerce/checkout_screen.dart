import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../../design/bloom_status.dart';
import 'cart_screen.dart';
import 'cart_shell.dart';
import 'demo_cart.dart';
import 'order_confirmed_screen.dart';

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
    this.onPaymentMethods,
    this.onTracking,
    this.onAddresses,
    this.onCancelled,
  });
  final bool preview;
  final DemoCart cart;
  final WidgetBuilder? onPaymentMethods, onAddresses, onCancelled, onTracking;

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
        action: bbCopy(context, 'تأكيد الطلب', 'Confirm order'),
        trailingAction: _glyph(context, 'shield', 20),
        onAction: widget.cart.items.isEmpty || p.dark
            ? null
            : () => showBloomPage(
                context,
                (_) => OrderConfirmedScreen(
                  preview: widget.preview,
                  onCancelled: widget.onCancelled,
                  onTracking: widget.onTracking,
                ),
              ),
        children: [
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
                  onTap: item == _Method.apple
                      ? p.dark
                          ? null
                          : () => showBloomPage(
                              context,
                              (_) => _PaymentFailed(
                                preview: widget.preview,
                                onPaymentMethods: widget.onPaymentMethods,
                              ),
                            )
                      : () => setState(() => _method = item),
                ),
            ],
          ),
          CartSummary(cart: widget.cart),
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
          Text(text, style: bbText(17, p.text, weight: 700, line: 24)),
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
    final address = bbCopy(
      context,
      'البيت - حي الرمال، شارع الشهداء',
      'Home - Al Rimal, Al Shuhada St.',
    );
    return Padding(
      padding: const EdgeInsets.all(14),
      child: Column(
        spacing: 12,
        children: [
          _Heading(
            glyph: 'pin',
            text: bbCopy(context, 'عنوان التوصيل', 'Delivery address'),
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
      spacing: 12,
      children: [
        _Heading(
          glyph: 'clock',
          text: bbCopy(context, 'وقت التوصيل', 'Delivery time'),
        ),
        Row(
          spacing: 10,
          children: [
            for (final fast in [true, false])
              Expanded(child: _TimeTile(fast: fast)),
          ],
        ),
      ],
    ),
  );
}

class _TimeTile extends StatelessWidget {
  const _TimeTile({required this.fast});
  final bool fast;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final en = Directionality.of(context) == TextDirection.ltr;
    final englishSchedule = en && !fast;
    return Container(
      height: 69,
      padding: englishSchedule
          ? const EdgeInsetsDirectional.only(end: 8)
          : const EdgeInsets.symmetric(horizontal: 12),
      decoration: BoxDecoration(
        color: fast ? p.wash : p.background,
        border: Border.all(
          color: fast ? const Color(0xFFFFBCB7) : p.border,
          width: fast ? 1.5 : 1,
        ),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.end,
        spacing: en && (p.dark || !fast) ? 6 : 10,
        children: [
          if (fast)
            Container(
              width: 24,
              height: 24,
              alignment: Alignment.center,
              decoration: BoxDecoration(shape: BoxShape.circle, color: p.brand),
              child: _glyph(context, 'check', 13),
            )
          else
            _glyph(
              context,
              'calendar',
              p.dark && en
                  ? 14
                  : englishSchedule
                  ? 20
                  : 22,
              p.dark ? p.text : null,
            ),
          Flexible(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.center,
              spacing: 2,
              children: [
                Text(
                  fast
                      ? bbCopy(context, 'أسرع وقت', 'ASAP')
                      : bbCopy(context, 'تحديد وقت', 'Schedule'),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: bbText(14, p.text, weight: 700, line: 20),
                ),
                Text(
                  fast
                      ? bbCopy(context, '25 - 35 دقيقة', '25 - 35 min')
                      : bbCopy(
                          context,
                          'اختر موعدًا مناسبًا',
                          'Pick a convenient time',
                        ),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: bbText(englishSchedule ? 11 : 12, p.muted, line: 16),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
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
        selected: method == _Method.apple ? null : selected,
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
  const _PaymentFailed({required this.preview, this.onPaymentMethods});
  final bool preview;
  final WidgetBuilder? onPaymentMethods;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arDark = p.dark && Directionality.of(context) == TextDirection.rtl;
    final prefix = arDark ? 'checkout-dark-ar' : 'payment-failed';
    return BloomStatusPage(
      preview: preview,
      title: bbCopy(context, 'الدفع', 'Payment'),
      heading: bbCopy(context, 'تعذّر إتمام الدفع', 'Payment failed'),
      caption: bbCopy(
        context,
        'ما تم خصم أي مبلغ من بطاقتك. جرّب بطاقة ثانية أو اختر الدفع عند الاستلام.',
        'No amount was charged to your card. Try another card or choose cash on delivery.',
      ),
      glyph: '$prefix-alert',
      backGlyph: '$prefix-back',
      indicatorColor: p.dark
          ? const Color(0xFFFF8A80)
          : const Color(0xFFB91C1C),
      illustrationWash: p.dark
          ? const Color(0xFF2E1517)
          : const Color(0xFFFEF2F2),
      extra: SizedBox(
        height: 52,
        child: BloomAction(
          onTap: onPaymentMethods == null
              ? null
              : () => showBloomPage(context, onPaymentMethods!),
          child: Center(
            child: Text(
              bbCopy(context, 'تغيير طريقة الدفع', 'Change payment method'),
              style: bbText(16, p.brand, weight: 700, line: 22),
            ),
          ),
        ),
      ),
      footer: Container(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
        height: preview ? 96 : 76,
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [
              Colors.white.withValues(alpha: 0),
              Colors.white,
              Colors.white,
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
                  bbCopy(context, 'حاول مرة أخرى', 'Try again'),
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

import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';

String cartGlyph(BuildContext context, String name) =>
    '${BloomColors.of(context).dark && Directionality.of(context) == TextDirection.rtl ? 'cart-dark-ar' : 'cart'}-$name';

class CartShell extends StatelessWidget {
  const CartShell({
    super.key,
    required this.preview,
    required this.title,
    required this.step,
    required this.children,
    required this.action,
    this.onAction,
    this.actionGlyph,
    this.trailingAction,
  });
  final bool preview;
  final String title, action;
  final int step;
  final List<Widget> children;
  final VoidCallback? onAction;
  final String? actionGlyph;
  final Widget? trailingAction;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final wide = BloomPage.desktop(MediaQuery.sizeOf(context).width);
    final actionButton = SizedBox(
      width: double.infinity,
      height: 54,
      child: BloomAction(
        color: p.brand,
        shadow: bbBrandShadow,
        onTap: onAction,
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          spacing: 8,
          children: [
            Text(
              action,
              style: bbText(16, Colors.white, weight: 700, line: 22),
            ),
            ?trailingAction,
            if (actionGlyph case final icon?)
              BloomGlyph(
                cartGlyph(context, icon),
                size: 20,
                flip: Directionality.of(context) == TextDirection.ltr,
              ),
          ],
        ),
      ),
    );
    return BloomPage(
      expansive: true,
      child: Stack(
        children: [
          Column(
            children: [
              BloomPageTitle(
                title: title,
                preview: preview,
                backGlyph: cartGlyph(context, 'back'),
                titleSize: 20,
                flipBack: Directionality.of(context) == TextDirection.rtl,
                height: 64,
                buttonSize: 44,
                backRadius: 16,
                buttonShadow: bbShadow,
              ),
              Expanded(
                child: ListView(
                  padding: EdgeInsets.fromLTRB(20, step == 2 ? 15 : 9, 20, 115),
                  children: [
                    if (wide)
                      Align(
                        alignment: AlignmentDirectional.centerStart,
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 860),
                          child: CartStepper(step: step),
                        ),
                      )
                    else
                      CartStepper(step: step),
                    const SizedBox(height: 20),
                    if (wide && children.length > 1)
                      Row(
                        key: const ValueKey('desktop-cart-columns'),
                        spacing: 28,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            flex: 7,
                            child: Column(
                              spacing: 14,
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: children.sublist(
                                0,
                                children.length - 1,
                              ),
                            ),
                          ),
                          Expanded(
                            flex: 4,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              spacing: 16,
                              children: [children.last, actionButton],
                            ),
                          ),
                        ],
                      )
                    else
                      for (final (i, child) in children.indexed) ...[
                        if (i > 0) const SizedBox(height: 14),
                        child,
                      ],
                  ],
                ),
              ),
            ],
          ),
          if (!wide)
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              child: Container(
                height: preview ? 94 : 74,
                padding: const EdgeInsets.fromLTRB(20, 10, 20, 0),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      Colors.white.withValues(alpha: 0),
                      Colors.white,
                      Colors.white,
                    ],
                    stops: [0, p.dark ? .30 : .35, 1],
                  ),
                ),
                child: Align(
                  alignment: Alignment.topCenter,
                  child: actionButton,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class CartStepper extends StatelessWidget {
  const CartStepper({super.key, required this.step});
  final int step;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final rtl = Directionality.of(context) == TextDirection.rtl;
    final labels = rtl
        ? ['السلة', 'الدفع', 'تأكيد الطلب']
        : ['Cart', 'Payment', 'Confirm order'];
    final compact = MediaQuery.sizeOf(context).width <= 330;
    return SizedBox(
      height: compact ? 72 : 58,
      child: LayoutBuilder(
        builder: (context, constraints) {
          final itemWidth = math.min(96.0, constraints.maxWidth / 3);
          return Stack(
            children: [
              Positioned(
                left: itemWidth / 2,
                right: itemWidth / 2,
                top: 13.5,
                child: Container(
                  height: 3,
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(99),
                    gradient: LinearGradient(
                      begin: rtl && p.dark
                          ? Alignment.centerRight
                          : Alignment.centerLeft,
                      end: rtl && p.dark
                          ? Alignment.centerLeft
                          : Alignment.centerRight,
                      colors: step == 1
                          ? [p.border, p.border]
                          : step == 3
                          ? [p.brand, p.brand]
                          : p.dark || !rtl
                          ? [p.brand, p.brand, p.border, p.border]
                          : [p.border, p.border, p.brand, p.brand],
                      stops: step == 2 ? [0, .5, .5, 1] : null,
                    ),
                  ),
                ),
              ),
              Row(
                textDirection: rtl && p.dark
                    ? TextDirection.rtl
                    : TextDirection.ltr,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  for (final (i, label) in labels.indexed)
                    SizedBox(
                      width: itemWidth,
                      child: Column(
                        spacing: 6,
                        children: [
                          Container(
                            width: 30,
                            height: 30,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: i < step ? p.brand : p.border,
                              boxShadow: i < step ? bbBrandShadow : null,
                            ),
                            child: i + 1 < step
                                ? const BloomGlyph(
                                    'checkout-stepCheck',
                                    size: 16,
                                  )
                                : Text(
                                    '${i + 1}',
                                    style: bbText(
                                      14,
                                      Colors.white,
                                      weight: 700,
                                      line: 17,
                                    ),
                                  ),
                          ),
                          Text(
                            label,
                            style: bbText(
                              12,
                              i + 1 <= step ? p.text : p.muted,
                              weight: 700,
                              line: 16,
                            ),
                            textAlign: TextAlign.center,
                            maxLines: compact ? 2 : 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ],
          );
        },
      ),
    );
  }
}

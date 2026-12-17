import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../../design/bloom_status.dart';
import '../commerce/demo_cart.dart';
import '../home/home_header.dart';
import 'orders_screen.dart';
import 'rate_order_screen.dart';

const _lightDots = [
  (21.0, 57.0, 8.0),
  (158.0, 38.0, 10.0),
  (28.0, 149.0, 12.0),
  (153.0, 149.0, 7.0),
];

const _arabicLightDots = [
  (158.0, 40.0, 10.0),
  (22.0, 58.0, 8.0),
  (28.0, 150.0, 12.0),
  (153.0, 150.0, 7.0),
];

/// Figma fixture 336:462 / 357:5153 / 338:4447 / 342:5361, with no order history writes.
class EmptyOrdersScreen extends StatelessWidget {
  const EmptyOrdersScreen({
    super.key,
    required this.preview,
    required this.cart,
    required this.cartPage,
    required this.ordersPage,
    required this.accountPage,
  });
  final bool preview;
  final DemoCart cart;
  final WidgetBuilder cartPage, ordersPage, accountPage;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final nav = Navigator.of(context);
    final arLight = !p.dark && Directionality.of(context) == TextDirection.rtl;
    void back() {
      if (p.dark) {
        nav.pushReplacement(MaterialPageRoute<void>(builder: ordersPage));
      } else {
        nav.maybePop();
      }
    }

    void home() => nav.popUntil((route) => route.isFirst);
    return BloomStatusPage(
      preview: preview,
      title: bbCopy(context, 'الطلبات', 'Orders'),
      heading: bbCopy(context, 'لا توجد طلبات بعد', 'No orders yet'),
      caption: bbCopy(
        context,
        'أول طلب إلك بستنّاك! اطلب الآن وتابع حالة طلبك خطوة بخطوة من هون.',
        'Your first order is waiting! Order now and track it step by step here.',
      ),
      captionWidth: 320,
      glyph: p.dark || arLight
          ? ordersGlyph(context, 'receipt')
          : 'orders-en-dark-receipt',
      backGlyph: p.dark ? ordersGlyph(context, 'back') : 'cart-back',
      bodyWash: !p.dark,
      illustrationDots: p.dark
          ? null
          : arLight
          ? _arabicLightDots
          : _lightDots,
      washAtStart: arLight,
      onBack: back,
      extra: Padding(
        padding: const EdgeInsets.only(top: 24),
        child: SizedBox(
          width: 240,
          height: 52,
          child: BloomAction(
            onTap: home,
            color: p.brand,
            radius: 26,
            child: Center(
              child: Text(
                bbCopy(context, 'اطلب الآن', 'Order now'),
                style: bbText(16, p.background, weight: 700),
              ),
            ),
          ),
        ),
      ),
      footer: ListenableBuilder(
        listenable: cart,
        builder: (context, _) => BloomNav(
          active: BloomTab.orders,
          activeWidth: 108,
          count: cart.count,
          preview: preview,
          onActive: p.dark ? back : null,
          enabledTabs: p.dark
              ? null
              : {BloomTab.home, BloomTab.cart, if (!arLight) BloomTab.account},
          onTab: (tab) {
            switch (tab) {
              case BloomTab.home:
                home();
              case BloomTab.cart:
                showBloomPage(context, cartPage);
              case BloomTab.account:
                showBloomPage(context, accountPage);
              case BloomTab.orders:
                break;
            }
          },
        ),
      ),
    );
  }
}

/// Direct Figma pose 336:995 / 357:5561 / 338:4795 / 342:5749. No cancellation or refund runs.
class OrderCancelledScreen extends StatelessWidget {
  const OrderCancelledScreen({
    super.key,
    required this.preview,
    required this.ordersPage,
    this.onHelp,
  });
  final bool preview;
  final WidgetBuilder ordersPage;
  final WidgetBuilder? onHelp;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final nav = Navigator.of(context);
    final arLight = !p.dark && Directionality.of(context) == TextDirection.rtl;
    return BloomStatusPage(
      preview: preview,
      title: bbCopy(
        context,
        arLight ? 'الطلب \u2066258741#\u2069' : 'الطلب \u2066#258741\u2069',
        'Order #258741',
      ),
      heading: bbCopy(context, 'تم إلغاء طلبك', 'Your order was cancelled'),
      caption: bbCopy(
        context,
        arLight
            ? 'رح نرجّع مبلغ \u2066₪ 52.00\u2069 لبطاقتك خلال \u20663–5\u2069 أيام عمل. نعتذر عن الإزعاج.'
            : 'رح نرجّع مبلغ \u206652.00 ₪\u2069 لبطاقتك خلال \u20663–5\u2069 أيام عمل. نعتذر عن الإزعاج.',
        "We'll refund ₪52.00 to your card within 3–5 business days. Sorry for the inconvenience.",
      ),
      accessibleCaption: bbCopy(
        context,
        'هذه شاشة تجريبية. لم يُلغَ أي طلب ولا يوجد مبلغ مسترد.',
        'This is a demo cancellation screen. No order was cancelled and no refund is due.',
      ),
      captionWidth: 320,
      glyph: feedbackGlyph(context, 'cancelled'),
      backGlyph: p.dark
          ? bbCopy(
              context,
              feedbackGlyph(context, 'cancelBack'),
              'orders-en-dark-back',
            )
          : 'cart-back',
      bodyWash: !p.dark,
      illustrationDots: p.dark
          ? null
          : arLight
          ? _arabicLightDots
          : _lightDots,
      washAtStart: arLight,
      indicatorColor: Color(p.dark ? 0xFFFF8A80 : 0xFFC9130C),
      illustrationWash: Color(p.dark ? 0xFF2E1517 : 0xFFFDF0F0),
      onBack: () {
        if (p.dark) {
          nav.pushReplacement(MaterialPageRoute<void>(builder: ordersPage));
        } else {
          nav.maybePop();
        }
      },
      extra: SizedBox(
        width: 240,
        height: 52,
        child: BloomAction(
          onTap: onHelp == null ? null : () => showBloomPage(context, onHelp!),
          child: Center(
            child: Text(
              bbCopy(context, 'عرض المساعدة التجريبية', 'View demo help'),
              style: bbText(16, p.brand, weight: 700),
            ),
          ),
        ),
      ),
      footer: DecoratedBox(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [Color(0x00FFFFFF), Colors.white, Colors.white],
            stops: [0, .3, 1],
          ),
        ),
        child: Padding(
          padding: EdgeInsets.fromLTRB(20, 12, 20, preview ? 30 : 12),
          child: SizedBox(
            height: 54,
            child: BloomAction(
              onTap: () => nav.popUntil((route) => route.isFirst),
              color: p.brand,
              shadow: bbBrandShadow,
              radius: 20,
              child: Center(
                child: Text(
                  bbCopy(context, 'العودة إلى الرئيسية', 'Back to Home'),
                  style: bbText(16, Colors.white, weight: 700),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

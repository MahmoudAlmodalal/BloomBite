import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../catalog/catalog_menu.dart';
import '../catalog/catalog_product.dart';
import '../catalog/catalog_repository.dart';
import '../catalog/catalog_request.dart';
import '../identity/customer_screen.dart';
import '../identity/customer_session.dart';
import 'live_cart.dart';

class LiveCartScreen extends StatelessWidget {
  const LiveCartScreen({
    super.key,
    required this.cart,
    required this.session,
    this.onCheckout,
  });

  final LiveCart cart;
  final CustomerSession? session;
  final VoidCallback? onCheckout;

  Future<void> _run(Future<void> Function() action) async {
    try {
      await action();
    } on Exception {
      // State and error banner are updated by LiveCart.
    }
  }

  void _editLine(BuildContext context, CartLine line) {
    Navigator.push(
      context,
      MaterialPageRoute<void>(
        builder: (routeContext) => Scaffold(
          appBar: AppBar(
            title: Text(bbCopy(routeContext, 'تعديل الاختيارات', 'Edit choices')),
          ),
          body: SafeArea(
            child: CatalogRequest<Product>(
              key: ValueKey((line.restaurantId, line.itemId, line.key)),
              load: () =>
                  cart.repository.getProduct(line.restaurantId, line.itemId),
              onBack: () => Navigator.pop(routeContext),
              builder: (_, product) => CatalogProduct(
                product: product,
                restaurantId: line.restaurantId,
                cart: cart,
                editingLine: line,
                onSaved: () => Navigator.pop(routeContext),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _stepButton(
    BuildContext context, {
    required String label,
    required String symbol,
    required VoidCallback? onTap,
  }) {
    final p = BloomColors.of(context);
    final enabled = onTap != null;
    return BloomAction(
      label: label,
      onTap: onTap,
      radius: 12,
      color: enabled ? p.wash : p.elevated,
      child: SizedBox.square(
        dimension: 40,
        child: Center(
          child: Text(
            symbol,
            style: bbText(20, enabled ? p.brandText : p.muted, weight: 700),
          ),
        ),
      ),
    );
  }

  Widget _summarySection(
    BuildContext context, {
    required String title,
    required List<CartLine> lines,
    required int subtotal,
  }) {
    final p = BloomColors.of(context);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: p.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 8,
        children: [
          Text(title, style: bbText(16, p.text, weight: 800)),
          for (final line in lines)
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 2,
              children: [
                Text(
                  '${line.quantity} × ${line.name.inContext(context)}',
                  style: bbText(15, p.text, weight: 700),
                ),
                if (line.choiceNames.isNotEmpty)
                  Text(
                    line.choiceNames
                        .map((name) => name.inContext(context))
                        .join(' · '),
                    style: bbText(13, p.secondary),
                  ),
                Text(
                  line.price.formatCents(line.price.cents),
                  textDirection: TextDirection.ltr,
                  style: bbText(14, p.brandText, weight: 700),
                ),
              ],
            ),
          Divider(color: p.border),
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            children: [
              Text(
                bbCopy(context, 'المجموع الفرعي', 'Subtotal'),
                style: bbText(14, p.text, weight: 700),
              ),
              Text(
                lines.first.price.formatCents(subtotal),
                textDirection: TextDirection.ltr,
                style: bbText(15, p.brandText, weight: 800),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _errorBanner(BuildContext context, BloomColors p) {
    final isConflict = cart.hasConflict;
    final loadFailed =
        cart.isSignedIn &&
        cart.lines.isEmpty &&
        !cart.hasPendingMutation &&
        cart.errorCode != 'quantity_limit' &&
        cart.errorCode != 'calculate_failed';
    final message = isConflict
        ? bbCopy(
            context,
            'تغيّرت سلتك على جهاز آخر. أعد تحميل السلة للاطلاع على أحدث نسخة.',
            'Your cart changed on another device. Reload to see the latest version.',
          )
        : cart.errorCode == 'invalid_cart'
        ? bbCopy(
            context,
            'بعض العناصر لم تعد متاحة أو غير صالحة. راجع سلتك وحاول مجددًا.',
            'Some items are unavailable or invalid. Review your cart and try again.',
          )
        : cart.errorCode == 'quantity_limit'
        ? bbCopy(
            context,
            'الحد الأقصى للكمية هو 99 قطعة.',
            'Maximum quantity is 99 items.',
          )
        : cart.errorCode == 'calculate_failed'
        ? bbCopy(
            context,
            'تعذّر حساب السعر. حاول مجددًا.',
            'Could not calculate price. Try again.',
          )
        : loadFailed
        ? bbCopy(
            context,
            'تعذّر تحميل سلتك. حاول مجددًا.',
            'Could not load your cart. Try again.',
          )
        : bbCopy(
            context,
            'تعذّر تحديث السلة. حاول مجددًا.',
            'Could not update your cart. Try again.',
          );
    return Semantics(
      liveRegion: true,
      child: Container(
        margin: const EdgeInsets.only(bottom: 16),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: p.wash,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: p.brandText),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 10,
          children: [
            Text(message, style: bbText(14, p.text, weight: 700)),
            Wrap(
              spacing: 10,
              runSpacing: 8,
              children: [
                if (isConflict || loadFailed)
                  FilledButton(
                    onPressed: cart.busy || cart.loading
                        ? null
                        : () => _run(cart.reloadServer),
                    child: Text(
                      isConflict
                          ? bbCopy(context, 'إعادة تحميل السلة', 'Reload cart')
                          : bbCopy(context, 'إعادة المحاولة', 'Retry'),
                    ),
                  ),
                if (cart.hasPendingMutation && cart.errorCode != 'stale_cart')
                  OutlinedButton(
                    onPressed: cart.busy || cart.loading
                        ? null
                        : () => _run(cart.retryPendingMutation),
                    child: Text(bbCopy(context, 'إعادة المحاولة', 'Retry')),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _reconciliationPanel(BuildContext context, BloomColors p) {
    final canMerge = cart.canMergeGuest;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        Semantics(
          header: true,
          child: Text(
            bbCopy(
              context,
              'مراجعة السلة المحفوظة وسلة الزائر',
              'Review saved and guest carts',
            ),
            style: bbText(20, p.text, weight: 800),
          ),
        ),
        Text(
          canMerge
              ? bbCopy(
                  context,
                  'لديك أطباق في سلتك المحفوظة وأطباق أضفتها كزائر من نفس المطعم. اختر كيف تريد المتابعة.',
                  'You have items in your saved cart and guest cart from the same restaurant. Choose how to continue.',
                )
              : bbCopy(
                  context,
                  'تحتوي سلتك المحفوظة وسلة الزائر على أطباق من مطاعم أو عملات مختلفة ولا يمكن دمجهما. اختر السلة التي تريد الاحتفاظ بها.',
                  'Your saved and guest carts are from different restaurants or currencies and cannot be merged. Choose which cart to keep.',
                ),
          style: bbText(14, p.secondary, line: 20),
        ),
        _summarySection(
          context,
          title: bbCopy(context, 'السلة المحفوظة', 'Saved cart'),
          lines: cart.savedLines,
          subtotal: cart.savedSubtotal,
        ),
        _summarySection(
          context,
          title: bbCopy(context, 'سلة الزائر', 'Guest cart'),
          lines: cart.guestLines,
          subtotal: cart.guestSubtotal,
        ),
        if (canMerge)
          FilledButton(
            onPressed: cart.busy ? null : () => _run(cart.mergeGuestCart),
            child: Text(bbCopy(context, 'دمج السلتين', 'Merge carts')),
          ),
        OutlinedButton(
          onPressed: cart.busy ? null : cart.keepSavedCart,
          child: Text(
            bbCopy(context, 'الاحتفاظ بالسلة المحفوظة', 'Keep saved cart'),
          ),
        ),
        OutlinedButton(
          onPressed: cart.busy ? null : () => _run(cart.replaceWithGuestCart),
          child: Text(
            bbCopy(context, 'الاستبدال بسلة الزائر', 'Replace with guest cart'),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(bbCopy(context, 'السلة', 'Cart'))),
    body: SafeArea(
      child: ListenableBuilder(
        listenable: cart,
        builder: (context, _) {
          final lines = cart.lines;
          final p = BloomColors.of(context);
          final signedIn = session?.hasCustomerAccess == true;
          return ListView(
            padding: const EdgeInsets.all(20),
            children: [
              if (cart.loading || cart.busy)
                const Padding(
                  padding: EdgeInsets.only(bottom: 12),
                  child: LinearProgressIndicator(),
                ),
              if (cart.errorCode != null) _errorBanner(context, p),
              if (cart.reconciliationNeeded)
                _reconciliationPanel(context, p)
              else if (lines.isEmpty) ...[
                if (!(signedIn && !cart.loaded && cart.errorCode != null)) ...[
                  Text(
                    bbCopy(context, 'السلة فارغة', 'Your cart is empty'),
                    style: bbText(20, p.text, weight: 700),
                  ),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: () =>
                        Navigator.popUntil(context, (r) => r.isFirst),
                    child: Text(
                      bbCopy(context, 'تصفح المطاعم', 'Browse restaurants'),
                    ),
                  ),
                ],
              ] else ...[
                for (final line in lines)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        spacing: 8,
                        children: [
                          Text(
                            '${line.quantity} × ${line.name.inContext(context)}',
                            style: bbText(18, p.text, weight: 700),
                          ),
                          if (line.choiceNames.isNotEmpty)
                            Text(
                              line.choiceNames
                                  .map((name) => name.inContext(context))
                                  .join(' · '),
                            ),
                          Text(
                            line.price.formatCents(line.price.cents),
                            textDirection: TextDirection.ltr,
                            style: bbText(16, p.brandText, weight: 700),
                          ),
                          Wrap(
                            crossAxisAlignment: WrapCrossAlignment.center,
                            spacing: 10,
                            runSpacing: 8,
                            children: [
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                spacing: 8,
                                children: [
                                  _stepButton(
                                    context,
                                    label: bbCopy(
                                      context,
                                      'تقليل الكمية',
                                      'Decrease quantity',
                                    ),
                                    symbol: '−',
                                    onTap: !cart.busy && line.quantity > 1
                                        ? () => _run(
                                            () => cart.updateQuantity(
                                              line,
                                              line.quantity - 1,
                                            ),
                                          )
                                        : null,
                                  ),
                                  Text(
                                    '${line.quantity}',
                                    style: bbText(16, p.text, weight: 800),
                                  ),
                                  _stepButton(
                                    context,
                                    label: bbCopy(
                                      context,
                                      'زيادة الكمية',
                                      'Increase quantity',
                                    ),
                                    symbol: '+',
                                    onTap: !cart.busy && line.quantity < 99
                                        ? () => _run(
                                            () => cart.updateQuantity(
                                              line,
                                              line.quantity + 1,
                                            ),
                                          )
                                        : null,
                                  ),
                                ],
                              ),
                              TextButton(
                                onPressed: cart.busy
                                    ? null
                                    : () => _editLine(context, line),
                                child: Text(
                                  bbCopy(
                                    context,
                                    'تعديل الاختيارات',
                                    'Edit choices',
                                  ),
                                ),
                              ),
                              TextButton(
                                onPressed: cart.busy
                                    ? null
                                    : () => _run(() => cart.remove(line)),
                                child: Text(
                                  bbCopy(context, 'إزالة', 'Remove'),
                                  style: bbText(14, p.brandText, weight: 700),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                const Divider(),
                Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  children: [
                    Text(
                      bbCopy(context, 'المجموع الفرعي', 'Subtotal'),
                      style: bbText(18, p.text, weight: 700),
                    ),
                    Text(
                      lines.first.price.formatCents(cart.subtotal),
                      textDirection: TextDirection.ltr,
                      style: bbText(20, p.brandText, weight: 800),
                    ),
                  ],
                ),
                const SizedBox(height: 20),
                if (!signedIn)
                  FilledButton(
                    onPressed: session == null
                        ? null
                        : () => Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => CustomerScreen(session: session!),
                            ),
                          ),
                    child: Text(
                      bbCopy(
                        context,
                        'سجّل الدخول للدفع',
                        'Sign in to checkout',
                      ),
                    ),
                  )
                else
                  // Server cart remains valid after an invalid_cart mutation rejection;
                  // only block checkout while busy, conflicted, or awaiting reconciliation.
                  FilledButton(
                    onPressed:
                        !cart.busy &&
                            !cart.hasConflict &&
                            !cart.reconciliationNeeded &&
                            onCheckout != null
                        ? onCheckout
                        : null,
                    child: Text(
                      bbCopy(
                        context,
                        'المتابعة للدفع',
                        'Proceed to checkout',
                      ),
                    ),
                  ),
              ],
            ],
          );
        },
      ),
    ),
  );
}

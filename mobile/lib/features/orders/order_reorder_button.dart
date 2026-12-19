import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../identity/customer_session.dart';

class OrderReorderButton extends StatefulWidget {
  const OrderReorderButton({
    super.key,
    required this.session,
    required this.orderId,
    this.onOpenCart,
    this.compact = false,
  });

  final CustomerSession session;
  final String orderId;
  final VoidCallback? onOpenCart;
  final bool compact;

  @override
  State<OrderReorderButton> createState() => _OrderReorderButtonState();
}

enum _ReorderPanelKind { idle, confirmReplace, summary, error }

class _OrderReorderButtonState extends State<OrderReorderButton> {
  bool _busy = false;
  _ReorderPanelKind _panel = _ReorderPanelKind.idle;
  int _addedCount = 0;
  List<AccountData> _skipped = const [];
  List<AccountData> _repriced = const [];
  String _errorCode = '';

  Future<void> _submit({required bool replaceCart}) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final result = await widget.session.customerRequest(
        'account/orders/${Uri.encodeComponent(widget.orderId)}/reorder',
        data: {'replace_cart': replaceCart},
      );
      if (!mounted) return;
      final added = (result['added'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList(growable: false);
      final skipped = (result['skipped'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList(growable: false);
      final repriced = (result['repriced'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList(growable: false);

      if (skipped.isEmpty && repriced.isEmpty) {
        setState(() {
          _busy = false;
          _panel = _ReorderPanelKind.idle;
          _addedCount = added.length;
          _skipped = const [];
          _repriced = const [];
        });
        widget.onOpenCart?.call();
        return;
      }

      setState(() {
        _busy = false;
        _panel = _ReorderPanelKind.summary;
        _addedCount = added.length;
        _skipped = skipped;
        _repriced = repriced;
        _errorCode = '';
      });
    } on AccountError catch (err) {
      if (!mounted) return;
      if (err.code == 'cart_restaurant_conflict') {
        setState(() {
          _busy = false;
          _panel = _ReorderPanelKind.confirmReplace;
          _errorCode = err.code;
          _skipped = const [];
        });
        return;
      }
      final detailsSkipped = (err.details?['skipped'] as List? ?? const [])
          .whereType<Map<String, dynamic>>()
          .toList(growable: false);
      setState(() {
        _busy = false;
        _panel = _ReorderPanelKind.error;
        _errorCode = err.code;
        _skipped = detailsSkipped;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _panel = _ReorderPanelKind.error;
        _errorCode = 'network';
        _skipped = const [];
      });
    }
  }

  String _localizedName(Object? raw, bool isRtl, String fallback) {
    if (raw is Map) {
      final preferred = isRtl ? raw['ar'] : raw['en'];
      if (preferred is String && preferred.isNotEmpty) return preferred;
      final en = raw['en'];
      if (en is String && en.isNotEmpty) return en;
      final ar = raw['ar'];
      if (ar is String && ar.isNotEmpty) return ar;
    }
    return fallback;
  }

  String _skipReasonLabel(BuildContext context, String reason) {
    return switch (reason) {
      'item_unavailable' => bbCopy(
        context,
        'لم يعد متاحًا',
        'No longer available',
      ),
      'sold_out' => bbCopy(context, 'نفدت الكمية', 'Sold out'),
      'option_unavailable' => bbCopy(
        context,
        'الخيار المحدد غير متاح',
        'Selected option unavailable',
      ),
      'restaurant_unavailable' => bbCopy(
        context,
        'المطعم غير متاح',
        'Restaurant unavailable',
      ),
      'currency_mismatch' => bbCopy(
        context,
        'تغيرت العملة',
        'Currency changed',
      ),
      _ => bbCopy(context, 'غير متاح', 'Unavailable'),
    };
  }

  String _errorMessage(BuildContext context, String code) {
    return switch (code) {
      'restaurant_unavailable' => bbCopy(
        context,
        'هذا المطعم غير متاح حاليًا. لم يُضَف أي صنف ولم تتغير سلتك.',
        'This restaurant is currently unavailable. Nothing was added and your cart was not changed.',
      ),
      'no_available_items' => bbCopy(
        context,
        'لا تتوفر أي أصناف من هذا الطلب حاليًا. لم تتغير سلتك.',
        'None of the items from this order are currently available. Your cart was not changed.',
      ),
      'cart_unavailable' => bbCopy(
        context,
        'تعذّر دمج هذا الطلب مع الأصناف الحالية في سلتك. لم تتغير سلتك.',
        'Your current cart items could not be updated with this order. Your cart was not changed.',
      ),
      'unauthorized' => bbCopy(
        context,
        'يرجى تسجيل الدخول بحساب العميل لإعادة الطلب.',
        'Please sign in with your customer account to reorder.',
      ),
      'conflict' => bbCopy(
        context,
        'تم تحديث سلتك من جهاز آخر. يرجى المحاولة مرة أخرى.',
        'Your cart was updated on another device. Please try again.',
      ),
      _ => bbCopy(
        context,
        'تعذّرت إعادة الطلب حاليًا. يرجى المحاولة مرة أخرى.',
        'Could not reorder right now. Please try again.',
      ),
    };
  }

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final isRtl = Directionality.of(context) == TextDirection.rtl;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      spacing: 10,
      children: [
        Align(
          alignment: widget.compact
              ? AlignmentDirectional.centerStart
              : AlignmentDirectional.center,
          child: FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: colors.brand,
              foregroundColor: Colors.white,
              minimumSize: Size(0, widget.compact ? 36 : 44),
              padding: EdgeInsets.symmetric(
                horizontal: widget.compact ? 14 : 20,
              ),
            ),
            onPressed: _busy ? null : () => _submit(replaceCart: false),
            child: Text(
              _busy
                  ? bbCopy(context, 'جارٍ التحقق من القائمة…', 'Checking menu…')
                  : bbCopy(context, 'إعادة الطلب', 'Reorder'),
              style: bbText(
                widget.compact ? 13 : 14,
                Colors.white,
                weight: 800,
              ),
            ),
          ),
        ),
        if (_panel == _ReorderPanelKind.confirmReplace)
          _noticeCard(
            colors,
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 10,
              children: [
                Text(
                  bbCopy(
                    context,
                    'سلتك تحتوي على أصناف من مطعم آخر. هل تريد استبدال السلة وإعادة الطلب؟',
                    'Your cart has items from another restaurant. Replace cart and reorder?',
                  ),
                  style: bbText(13, colors.text, weight: 700),
                ),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: colors.brand,
                        foregroundColor: Colors.white,
                      ),
                      onPressed: _busy
                          ? null
                          : () => _submit(replaceCart: true),
                      child: Text(
                        bbCopy(context, 'استبدال السلة', 'Replace cart'),
                      ),
                    ),
                    OutlinedButton(
                      onPressed: _busy
                          ? null
                          : () => setState(() {
                              _panel = _ReorderPanelKind.idle;
                              _errorCode = '';
                            }),
                      child: Text(bbCopy(context, 'إلغاء', 'Cancel')),
                    ),
                  ],
                ),
              ],
            ),
          ),
        if (_panel == _ReorderPanelKind.summary)
          _noticeCard(
            colors,
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 8,
              children: [
                Text(
                  bbCopy(
                    context,
                    'تمت إضافة $_addedCount صنفًا بالأسعار الحالية.',
                    'Added $_addedCount item(s) at today\'s prices.',
                  ),
                  style: bbText(13, colors.text, weight: 800),
                ),
                if (_repriced.isNotEmpty) ...[
                  Text(
                    bbCopy(context, 'تحديثات الأسعار:', 'Price updates:'),
                    style: bbText(13, colors.text, weight: 700),
                  ),
                  for (final entry in _repriced)
                    Wrap(
                      spacing: 6,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          '${_localizedName(entry['name'], isRtl, entry['item_id']?.toString() ?? '')}:',
                          style: bbText(13, colors.secondary),
                        ),
                        Text(
                          '${entry['previous_amount']} → ${entry['current_amount']} ${entry['currency']}',
                          textDirection: TextDirection.ltr,
                          style: bbText(13, colors.secondary),
                        ),
                      ],
                    ),
                ],
                if (_skipped.isNotEmpty) ...[
                  Text(
                    bbCopy(context, 'أصناف لم تُضَف:', 'Skipped items:'),
                    style: bbText(13, colors.text, weight: 700),
                  ),
                  for (final entry in _skipped)
                    Text(
                      '${_localizedName(entry['name'], isRtl, entry['item_id']?.toString() ?? '')} — '
                      '${_skipReasonLabel(context, entry['reason']?.toString() ?? '')}',
                      style: bbText(13, colors.secondary),
                    ),
                ],
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: colors.brand,
                    foregroundColor: Colors.white,
                  ),
                  onPressed: widget.onOpenCart,
                  child: Text(bbCopy(context, 'الانتقال إلى السلة', 'Go to cart')),
                ),
              ],
            ),
          ),
        if (_panel == _ReorderPanelKind.error)
          _noticeCard(
            colors,
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 6,
              children: [
                Text(
                  _errorMessage(context, _errorCode),
                  style: bbText(13, colors.text, weight: 700),
                ),
                for (final entry in _skipped)
                  Text(
                    '${_localizedName(entry['name'], isRtl, entry['item_id']?.toString() ?? '')} — '
                    '${_skipReasonLabel(context, entry['reason']?.toString() ?? '')}',
                    style: bbText(13, colors.secondary),
                  ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _noticeCard(BloomColors colors, Widget child) => Container(
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(
      color: colors.elevated,
      borderRadius: BorderRadius.circular(14),
      border: Border.all(color: colors.border),
    ),
    child: child,
  );
}

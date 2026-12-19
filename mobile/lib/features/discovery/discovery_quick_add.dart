import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../catalog/catalog_repository.dart';
import '../commerce/live_cart.dart';
import '../identity/customer_session.dart';
import 'discovery_repository.dart';

enum QuickAddOutcome {
  added,
  configure,
  conflict,
  unavailable,
  stale,
  limit,
  disabled,
  error,
}

class QuickAddResult {
  const QuickAddResult({
    required this.outcome,
    this.quantity,
    this.price,
    this.route,
    this.currentRestaurantId,
  });

  final QuickAddOutcome outcome;
  final int? quantity;
  final Price? price;
  final String? route;
  final String? currentRestaurantId;
}

bool isDiscoveryProductEligible(DiscoveryTarget target) {
  return target is DiscoveryProduct &&
      target.open &&
      !target.paused &&
      target.inStock &&
      !target.requiresChoices;
}

bool productRequiresChoices(Product product) {
  return product.groups.any((group) => group.min > 0);
}

String productConfigurationRoute(String restaurantId, String itemId) {
  return '/products/$restaurantId/$itemId';
}

Future<QuickAddResult> performDiscoveryQuickAdd({
  required DiscoveryTarget target,
  required CatalogRepository repository,
  required LiveCart? cart,
}) async {
  if (cart == null) {
    return const QuickAddResult(outcome: QuickAddOutcome.disabled);
  }
  if (target is! DiscoveryProduct || !isDiscoveryProductEligible(target)) {
    return const QuickAddResult(outcome: QuickAddOutcome.unavailable);
  }

  final Product fresh;
  try {
    fresh = await repository.getProduct(target.restaurantId, target.id);
  } on CatalogUnavailable {
    return const QuickAddResult(outcome: QuickAddOutcome.unavailable);
  } on Exception {
    return const QuickAddResult(outcome: QuickAddOutcome.error);
  }

  if (!fresh.open || fresh.paused || !fresh.inStock) {
    return const QuickAddResult(outcome: QuickAddOutcome.unavailable);
  }
  if (productRequiresChoices(fresh)) {
    return QuickAddResult(
      outcome: QuickAddOutcome.configure,
      route: productConfigurationRoute(target.restaurantId, target.id),
    );
  }

  if (cart.wouldReplaceRestaurant(
    target.restaurantId,
    fresh.dish.price.currency,
  )) {
    final currentId = cart.lines.isEmpty ? '' : cart.lines.first.restaurantId;
    return QuickAddResult(
      outcome: QuickAddOutcome.conflict,
      currentRestaurantId: currentId,
    );
  }

  final targetKey = CartLine.configuration(
    target.restaurantId,
    target.id,
    const [],
  );
  try {
    await cart.add(target.restaurantId, fresh, const {}, 1);
    final match = cart.lines.cast<CartLine?>().firstWhere(
      (line) => line?.key == targetKey,
      orElse: () => null,
    );
    if (match == null) {
      return const QuickAddResult(outcome: QuickAddOutcome.error);
    }
    return QuickAddResult(
      outcome: QuickAddOutcome.added,
      quantity: match.quantity,
      price: match.price,
    );
  } on IncompatibleCartException catch (e) {
    return QuickAddResult(
      outcome: QuickAddOutcome.conflict,
      currentRestaurantId: e.currentRestaurantId,
    );
  } on CartQuantityBoundException {
    return const QuickAddResult(outcome: QuickAddOutcome.limit);
  } on AccountError catch (e) {
    if (e.code == 'stale_cart' || e.code == 'retry') {
      return const QuickAddResult(outcome: QuickAddOutcome.stale);
    }
    if (e.code == 'invalid_cart') {
      return const QuickAddResult(outcome: QuickAddOutcome.unavailable);
    }
    return const QuickAddResult(outcome: QuickAddOutcome.error);
  } on CatalogUnavailable {
    return const QuickAddResult(outcome: QuickAddOutcome.unavailable);
  } on FormatException {
    return const QuickAddResult(outcome: QuickAddOutcome.unavailable);
  } on Exception {
    return const QuickAddResult(outcome: QuickAddOutcome.error);
  }
}

class DiscoveryQuickAddButton extends StatefulWidget {
  const DiscoveryQuickAddButton({
    super.key,
    required this.target,
    required this.repository,
    required this.cart,
    this.cartEnabled = true,
    this.onConfigure,
  });

  final DiscoveryTarget target;
  final CatalogRepository repository;
  final LiveCart? cart;
  final bool cartEnabled;
  final ValueChanged<String>? onConfigure;

  @override
  State<DiscoveryQuickAddButton> createState() =>
      _DiscoveryQuickAddButtonState();
}

class _DiscoveryQuickAddButtonState extends State<DiscoveryQuickAddButton> {
  bool _busy = false;
  QuickAddResult? _result;

  Future<void> _onPressed() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _result = null;
    });
    final outcome = await performDiscoveryQuickAdd(
      target: widget.target,
      repository: widget.repository,
      cart: widget.cartEnabled ? widget.cart : null,
    );
    if (!mounted) return;
    if (outcome.outcome == QuickAddOutcome.configure && outcome.route != null) {
      setState(() => _busy = false);
      final onConfigure = widget.onConfigure;
      if (onConfigure != null) {
        onConfigure(outcome.route!);
      } else {
        Navigator.pushNamed(context, outcome.route!);
      }
      return;
    }
    setState(() {
      _busy = false;
      _result = outcome;
    });
  }

  Widget _feedback(BuildContext context, QuickAddResult result) {
    final colors = BloomColors.of(context);
    final message = switch (result.outcome) {
      QuickAddOutcome.added => bbCopy(
        context,
        'تمت الإضافة · الكمية ${result.quantity} · ${result.price?.amount ?? ''} ${result.price?.currency ?? ''}',
        'Added · Qty ${result.quantity} · ${result.price?.amount ?? ''} ${result.price?.currency ?? ''}',
      ),
      QuickAddOutcome.conflict => bbCopy(
        context,
        'تحتوي سلتك على أطباق من مطعم آخر. لم يتم تغييرها.',
        'Your cart has items from another restaurant. It was not changed.',
      ),
      QuickAddOutcome.unavailable => bbCopy(
        context,
        'هذا الطبق لم يعد متاحًا.',
        'This dish is no longer available.',
      ),
      QuickAddOutcome.stale => bbCopy(
        context,
        'تغيرت سلتك من جهاز آخر. حدّث وحاول مرة أخرى.',
        'Your cart changed elsewhere. Refresh and try again.',
      ),
      QuickAddOutcome.limit => bbCopy(
        context,
        'بلغت الحد الأقصى للكمية (99).',
        'Maximum quantity (99) reached.',
      ),
      _ => bbCopy(
        context,
        'تعذرت الإضافة الآن. حاول مرة أخرى.',
        'Could not add right now. Try again.',
      ),
    };
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Text(
        message,
        style: bbText(
          13,
          result.outcome == QuickAddOutcome.added
              ? colors.brandText
              : colors.secondary,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.cartEnabled ||
        widget.cart == null ||
        !isDiscoveryProductEligible(widget.target)) {
      return const SizedBox.shrink();
    }
    final result = _result;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        OutlinedButton(
          onPressed: _busy ? null : _onPressed,
          child: Text(
            _busy
                ? bbCopy(context, 'جارٍ الإضافة…', 'Adding…')
                : bbCopy(context, 'إضافة سريعة', 'Quick add'),
          ),
        ),
        if (result != null) _feedback(context, result),
      ],
    );
  }
}

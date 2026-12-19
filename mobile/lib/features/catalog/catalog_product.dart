import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../commerce/live_cart.dart';
import 'catalog_menu.dart';
import 'catalog_repository.dart';

class CatalogProduct extends StatefulWidget {
  const CatalogProduct({
    super.key,
    required this.product,
    this.restaurantId,
    this.cart,
    this.editingLine,
    this.onSaved,
  });
  final Product product;
  final String? restaurantId;
  final LiveCart? cart;
  final CartLine? editingLine;
  final VoidCallback? onSaved;

  @override
  State<CatalogProduct> createState() => _CatalogProductState();
}

class _CatalogProductState extends State<CatalogProduct> {
  int _quantity = 1;
  final _selected = <String, Set<ProductChoice>>{};
  bool _saving = false;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    final line = widget.editingLine;
    if (line != null) {
      _quantity = line.quantity.clamp(1, 99);
      final chosen = line.selections
          .map((s) => '${s['group_id']}:${s['choice_id']}')
          .toSet();
      for (final group in widget.product.groups) {
        final matches = group.choices
            .where((c) => c.available && chosen.contains('${group.id}:${c.id}'))
            .toSet();
        if (matches.isNotEmpty) {
          _selected[group.id] = matches;
        }
      }
    }
  }

  Future<bool> _confirmReplace() async {
    final result = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(
          bbCopy(dialogContext, 'استبدال السلة الحالية؟', 'Replace current cart?'),
        ),
        content: Text(
          bbCopy(
            dialogContext,
            'تحتوي سلتك على أطباق من مطعم أو عملة مختلفة. ستؤدي إضافة هذا الطبق إلى استبدال السلة الحالية.',
            'Your cart has items from another restaurant or currency. Adding this dish will replace your current cart.',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: Text(bbCopy(dialogContext, 'إلغاء', 'Cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: Text(bbCopy(dialogContext, 'استبدال السلة', 'Replace cart')),
          ),
        ],
      ),
    );
    return result == true;
  }

  Future<void> _add() async {
    final cart = widget.cart!;
    final restaurantId = widget.restaurantId!;
    final editing = widget.editingLine;
    if (editing == null &&
        cart.wouldReplaceRestaurant(
          restaurantId,
          widget.product.dish.price.currency,
        )) {
      final confirmed = await _confirmReplace();
      if (!confirmed || !mounted) return;
      setState(() {
        _saving = true;
        _failed = false;
      });
      try {
        await cart.replaceWith(restaurantId, widget.product, _selected, _quantity);
        if (mounted && ModalRoute.of(context)!.isCurrent) {
          Navigator.pushNamed(context, '/cart');
        }
      } on Exception {
        if (mounted) setState(() => _failed = true);
      } finally {
        if (mounted) setState(() => _saving = false);
      }
      return;
    }

    setState(() {
      _saving = true;
      _failed = false;
    });
    try {
      if (editing != null) {
        await cart.replaceLine(
          editing,
          restaurantId,
          widget.product,
          _selected,
          _quantity,
        );
        if (mounted) {
          if (widget.onSaved != null) {
            widget.onSaved!();
          } else if (ModalRoute.of(context)?.isCurrent == true) {
            Navigator.pop(context);
          }
        }
      } else {
        await cart.add(restaurantId, widget.product, _selected, _quantity);
        if (mounted && ModalRoute.of(context)!.isCurrent) {
          Navigator.pushNamed(context, '/cart');
        }
      }
    } on IncompatibleCartException {
      if (!mounted) return;
      setState(() => _saving = false);
      final confirmed = await _confirmReplace();
      if (!confirmed || !mounted) return;
      setState(() {
        _saving = true;
        _failed = false;
      });
      try {
        await cart.replaceWith(restaurantId, widget.product, _selected, _quantity);
        if (mounted && ModalRoute.of(context)!.isCurrent) {
          Navigator.pushNamed(context, '/cart');
        }
      } on Exception {
        if (mounted) setState(() => _failed = true);
      } finally {
        if (mounted) setState(() => _saving = false);
      }
    } on Exception {
      if (mounted) setState(() => _failed = true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final product = widget.product;
    final dish = product.dish;
    final price = dish.price;
    final unit = _selected.values
        .expand((group) => group)
        .fold(price.cents, (total, choice) => total + choice.delta);
    final photo = ClipRRect(
      borderRadius: BorderRadius.circular(24),
      child: AspectRatio(
        aspectRatio: 1.6,
        child: CatalogImage(url: dish.imageUrl),
      ),
    );
    final details = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 12,
      children: [
        Text(
          dish.name.inContext(context),
          style: bbText(26, colors.text, weight: 800),
        ),
        Text(
          dish.description.inContext(context),
          style: bbText(16, colors.secondary, line: 24),
        ),
        Text(
          "${bbCopy(context, 'سعر الطبق', 'Base price')} · ${price.amount} ${price.currency}",
          style: bbText(16, colors.text, weight: 700),
        ),
        if (!product.inStock || product.paused || !product.open)
          CatalogStatus(
            paused: product.paused,
            open: product.open,
            soldOut: !product.inStock,
          ),
        for (final group in product.groups)
          _Choices(
            group: group,
            price: price,
            selected: _selected[group.id] ?? const {},
            onChanged: (choices) =>
                setState(() => _selected[group.id] = choices),
          ),
        Divider(color: colors.border),
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          runSpacing: 8,
          children: [
            Text(
              bbCopy(context, 'الكمية', 'Quantity'),
              style: bbText(16, colors.text, weight: 700),
            ),
            Row(
              mainAxisSize: MainAxisSize.min,
              spacing: 14,
              children: [
                _step(context, -1),
                Text('$_quantity', style: bbText(18, colors.text, weight: 800)),
                _step(context, 1),
              ],
            ),
          ],
        ),
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          children: [
            Text(
              bbCopy(context, 'الإجمالي', 'Total'),
              style: bbText(18, colors.text, weight: 800),
            ),
            Semantics(
              liveRegion: true,
              child: Text(
                price.formatCents(unit * _quantity),
                textDirection: TextDirection.ltr,
                style: bbText(22, colors.brandText, weight: 800),
              ),
            ),
          ],
        ),
        FilledButton(
          onPressed:
              !_saving &&
                  widget.cart != null &&
                  product.inStock &&
                  product.open &&
                  !product.paused &&
                  product.groups.every(
                    (g) => (_selected[g.id]?.length ?? 0) >= g.min,
                  )
              ? _add
              : null,
          child: Text(
            widget.editingLine != null
                ? bbCopy(context, 'حفظ التعديلات', 'Save changes')
                : bbCopy(context, 'أضف إلى السلة', 'Add to cart'),
          ),
        ),
        if (_failed)
          Text(
            bbCopy(
              context,
              'تعذر التحقق من الاختيارات. حاول مجددًا.',
              'Could not validate your selection. Try again.',
            ),
            style: bbText(14, colors.secondary),
            textAlign: TextAlign.center,
          ),
      ],
    );
    return Align(
      alignment: Alignment.topCenter,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 1000),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: AbsorbPointer(
            absorbing: _saving,
            child: LayoutBuilder(
              builder: (_, constraints) => constraints.maxWidth >= 700
                  ? Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 32,
                      children: [
                        Expanded(child: photo),
                        Expanded(child: details),
                      ],
                    )
                  : Column(spacing: 20, children: [photo, details]),
            ),
          ),
        ),
      ),
    );
  }

  Widget _step(BuildContext context, int delta) {
    final colors = BloomColors.of(context);
    final next = _quantity + delta;
    final enabled = next >= 1 && next <= 99;
    return BloomAction(
      label: delta > 0
          ? bbCopy(context, 'زيادة الكمية', 'Increase quantity')
          : bbCopy(context, 'تقليل الكمية', 'Decrease quantity'),
      onTap: enabled ? () => setState(() => _quantity = next) : null,
      radius: 14,
      color: enabled ? colors.wash : colors.elevated,
      child: SizedBox.square(
        dimension: 48,
        child: Center(
          child: Text(
            delta > 0 ? '+' : '−',
            style: bbText(
              24,
              enabled ? colors.brandText : colors.muted,
              weight: 700,
            ),
          ),
        ),
      ),
    );
  }
}

class _Choices extends StatelessWidget {
  const _Choices({
    required this.group,
    required this.price,
    required this.selected,
    required this.onChanged,
  });

  final ChoiceGroup group;
  final Price price;
  final Set<ProductChoice> selected;
  final ValueChanged<Set<ProductChoice>> onChanged;

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final single = group.min == 1 && group.max == 1;
    final remaining = group.min - selected.length;
    final limit = !single && selected.length == group.max;
    final bounds = group.min == group.max
        ? '${group.min}'
        : '${group.min}–${group.max}';
    final hint = remaining > 0
        ? bbCopy(context, 'اختر $remaining إضافي', 'Choose $remaining more')
        : limit
        ? bbCopy(
            context,
            'بلغت الحد الأقصى للاختيارات',
            'Selection limit reached',
          )
        : bbCopy(context, 'اختر $bounds', 'Choose $bounds');

    Widget option(ProductChoice choice) {
      final checked = selected.contains(choice);
      final enabled = choice.available && (!limit || checked);
      return BloomAction(
        radius: 14,
        color: checked ? colors.wash : colors.card,
        border: checked ? colors.brandText : colors.border,
        selected: checked,
        onTap: !enabled
            ? null
            : () {
                if (single) {
                  onChanged({choice});
                } else if (checked) {
                  onChanged({...selected}..remove(choice));
                } else {
                  onChanged({...selected, choice});
                }
              },
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Wrap(
            alignment: WrapAlignment.spaceBetween,
            spacing: 10,
            runSpacing: 6,
            children: [
              Row(
                mainAxisSize: MainAxisSize.min,
                spacing: 10,
                children: [
                  Icon(
                    single
                        ? (checked
                              ? Icons.radio_button_checked
                              : Icons.radio_button_unchecked)
                        : (checked
                              ? Icons.check_box
                              : Icons.check_box_outline_blank),
                    color: checked ? colors.brandText : colors.muted,
                    size: 20,
                  ),
                  Flexible(
                    child: Text(
                      choice.name.inContext(context),
                      style: bbText(
                        15,
                        enabled ? colors.text : colors.muted,
                        weight: 700,
                      ),
                    ),
                  ),
                ],
              ),
              if (!choice.available)
                Text(
                  bbCopy(context, 'غير متاح', 'Unavailable'),
                  style: bbText(14, colors.secondary),
                )
              else if (choice.delta > 0)
                Text(
                  '+${price.formatCents(choice.delta)}',
                  textDirection: TextDirection.ltr,
                  style: bbText(14, colors.secondary),
                ),
            ],
          ),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        Divider(color: colors.border),
        Text(
          group.name.inContext(context),
          style: bbText(18, colors.text, weight: 800),
        ),
        Semantics(
          liveRegion: true,
          child: Text(hint, style: bbText(14, colors.secondary)),
        ),
        for (final choice in group.choices) option(choice),
      ],
    );
  }
}

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import 'catalog_menu.dart';
import 'catalog_repository.dart';

class CatalogProduct extends StatefulWidget {
  const CatalogProduct({super.key, required this.product});
  final Product product;

  @override
  State<CatalogProduct> createState() => _CatalogProductState();
}

class _CatalogProductState extends State<CatalogProduct> {
  int _quantity = 1;

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final product = widget.product;
    final dish = product.dish;
    final price = dish.price;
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
        if (!product.inStock)
          Text(
            bbCopy(context, 'نفدت الكمية', 'Sold out'),
            style: bbText(16, colors.brandText, weight: 700),
          ),
        if (product.paused || !product.open)
          Text(
            product.paused
                ? bbCopy(context, 'الطلبات متوقفة مؤقتًا', 'Ordering paused')
                : bbCopy(context, 'المطعم مغلق', 'Restaurant closed'),
            style: bbText(16, colors.brandText, weight: 700),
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
                price.formatCents(price.cents * _quantity),
                textDirection: TextDirection.ltr,
                style: bbText(22, colors.brandText, weight: 800),
              ),
            ),
          ],
        ),
        FilledButton(
          onPressed: null,
          child: Text(bbCopy(context, 'أضف إلى السلة', 'Add to cart')),
        ),
      ],
    );
    return Align(
      alignment: Alignment.topCenter,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 1000),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: LayoutBuilder(
            builder: (_, constraints) => constraints.maxWidth >= 700
                ? Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 32,
                    children: [Expanded(child: photo), Expanded(child: details)],
                  )
                : Column(spacing: 20, children: [photo, details]),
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
            style: bbText(24, enabled ? colors.brandText : colors.muted, weight: 700),
          ),
        ),
      ),
    );
  }
}

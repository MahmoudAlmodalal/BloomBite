import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../delivery/coverage.dart';
import '../identity/customer_session.dart';
import 'catalog_repository.dart';
import 'catalog_request.dart';

extension CatalogTranslation on LocalizedText {
  String inContext(BuildContext context) => bbCopy(context, ar, en);
}

class CatalogStatus extends StatelessWidget {
  const CatalogStatus({
    super.key,
    this.paused = false,
    this.open = true,
    this.soldOut = false,
  });
  final bool paused, open, soldOut;

  @override
  Widget build(BuildContext context) {
    final style = bbText(15, BloomColors.of(context).brandText, weight: 700);
    return Wrap(
      spacing: 10,
      runSpacing: 6,
      children: [
        if (paused)
          Text(
            bbCopy(context, 'الطلبات متوقفة مؤقتًا', 'Ordering paused'),
            style: style,
          ),
        if (!open)
          Text(
            bbCopy(context, 'المطعم مغلق', 'Restaurant closed'),
            style: style,
          ),
        if (soldOut)
          Text(bbCopy(context, 'نفد المخزون', 'Sold out'), style: style),
      ],
    );
  }
}

class CatalogImage extends StatelessWidget {
  const CatalogImage({super.key, required this.url});
  final String? url;

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    final placeholder = Semantics(
      container: true,
      label: bbCopy(context, 'الصورة غير متوفرة', 'Image unavailable'),
      child: ColoredBox(
        color: colors.elevated,
        child: Center(
          child: BloomGlyph('restaurant-info-ar-image', color: colors.muted),
        ),
      ),
    );
    final source = url;
    if (source == null) return placeholder;
    return Image.network(
      source,
      fit: BoxFit.cover,
      excludeFromSemantics: true,
      errorBuilder: (_, _, _) => placeholder,
    );
  }
}

class CatalogMenu extends StatefulWidget {
  const CatalogMenu({super.key, required this.menu, this.session});
  final Menu menu;
  final CustomerSession? session;

  @override
  State<CatalogMenu> createState() => _CatalogMenuState();
}

class _CatalogMenuState extends State<CatalogMenu> {
  String? _selected;

  @override
  void didUpdateWidget(CatalogMenu oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.menu.id != widget.menu.id ||
        !widget.menu.sections.any((s) => s.id == _selected)) {
      _selected = null;
    }
  }

  @override
  Widget build(BuildContext context) {
    final menu = widget.menu;
    final availability = menu.availability;
    final colors = BloomColors.of(context);

    Widget filter(String? id, String label) {
      final active = id == _selected;
      return BloomAction(
        key: ValueKey(id),
        selected: active,
        onTap: () => setState(() => _selected = id),
        color: active ? colors.wash : colors.elevated,
        border: active ? colors.brandText : colors.border,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          child: Text(
            label,
            style: bbText(
              14,
              active ? colors.brandText : colors.text,
              weight: 700,
            ),
          ),
        ),
      );
    }

    return Align(
      alignment: Alignment.topCenter,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 800),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(20),
              child: SizedBox(
                height: 144,
                child: CatalogImage(url: menu.coverUrl),
              ),
            ),
            const SizedBox(height: 16),
            Text(
              menu.name.inContext(context),
              style: bbText(24, colors.text, weight: 800),
            ),
            if (availability != null)
              CatalogStatus(
                open: availability.open,
                paused: availability.paused,
              )
            else if (CatalogRequest.retryOf<Menu>(context) case final retry?)
              Wrap(
                spacing: 8,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    bbCopy(
                      context,
                      'حالة التوفر غير معروفة',
                      'Availability unknown',
                    ),
                    style: bbText(15, colors.secondary),
                  ),
                  TextButton(
                    onPressed: retry,
                    child: Text(bbCopy(context, 'إعادة المحاولة', 'Try again')),
                  ),
                ],
              ),
            const SizedBox(height: 6),
            Text(
              menu.description.inContext(context),
              style: bbText(15, colors.secondary),
            ),
            if (widget.session case final session?)
              Coverage(session: session, restaurantId: menu.id),
            const SizedBox(height: 20),
            if (menu.sections.isEmpty)
              Text(
                bbCopy(
                  context,
                  'لا توجد أقسام في القائمة بعد.',
                  'No menu sections yet.',
                ),
                style: bbText(16, colors.secondary),
              )
            else
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  filter(null, bbCopy(context, 'الكل', 'All')),
                  for (final section in menu.sections)
                    filter(section.id, section.name.inContext(context)),
                ],
              ),
            for (final section in menu.sections)
              if (_selected == null || section.id == _selected) ...[
                Padding(
                  key: ValueKey(section.id),
                  padding: const EdgeInsets.only(top: 24, bottom: 12),
                  child: Text(
                    section.name.inContext(context),
                    style: bbText(18, colors.text, weight: 800),
                  ),
                ),
                if (section.items.isEmpty)
                  Text(
                    bbCopy(
                      context,
                      'لا توجد أطباق في هذا القسم.',
                      'No dishes in this section.',
                    ),
                    style: bbText(15, colors.secondary),
                  ),
                for (final dish in section.items)
                  _DishCard(
                    key: ValueKey(dish.id),
                    dish: dish,
                    soldOut: availability?.soldOut.contains(dish.id) ?? false,
                    onTap: () => Navigator.pushNamed(
                      context,
                      '/products/${menu.id}/${dish.id}',
                    ),
                  ),
              ],
          ],
        ),
      ),
    );
  }
}

class _DishCard extends StatelessWidget {
  const _DishCard({
    required super.key,
    required this.dish,
    required this.onTap,
    required this.soldOut,
  });
  final Dish dish;
  final VoidCallback onTap;
  final bool soldOut;

  @override
  Widget build(BuildContext context) {
    final colors = BloomColors.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: BloomAction(
        onTap: onTap,
        border: colors.border,
        color: colors.card,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            spacing: 12,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(14),
                child: SizedBox.square(
                  dimension: MediaQuery.sizeOf(context).width <= 330 ? 64 : 88,
                  child: CatalogImage(url: dish.imageUrl),
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 6,
                  children: [
                    Text(
                      dish.name.inContext(context),
                      style: bbText(16, colors.text, weight: 800),
                    ),
                    if (soldOut) const CatalogStatus(soldOut: true),
                    Text(
                      dish.description.inContext(context),
                      style: bbText(14, colors.secondary),
                    ),
                    Text(
                      '${dish.price.amount} ${dish.price.currency}',
                      semanticsLabel:
                          "${bbCopy(context, 'السعر', 'Price')} ${dish.price.amount} ${dish.price.currency}",
                      textDirection: TextDirection.ltr,
                      style: bbText(16, colors.brandText, weight: 800),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

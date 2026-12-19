import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../catalog/catalog_menu.dart';
import '../catalog/catalog_repository.dart';
import '../catalog/catalog_request.dart';
import '../identity/customer_session.dart';
import 'coverage.dart';
import 'destination_screen.dart';

/// The preview cart carries no live restaurant id. Check only an explicit choice.
class CheckoutDelivery extends StatefulWidget {
  const CheckoutDelivery({
    super.key,
    required this.session,
    required this.repository,
  });

  final CustomerSession session;
  final CatalogRepository? repository;

  @override
  State<CheckoutDelivery> createState() => _CheckoutDeliveryState();
}

class _CheckoutDeliveryState extends State<CheckoutDelivery>
    with AutomaticKeepAliveClientMixin {
  String? restaurantId;

  // Keep the explicit choice when the payment list scrolls this card offscreen.
  @override
  bool get wantKeepAlive => true;

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final colors = BloomColors.of(context);
    return Card.outlined(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 8,
          children: [
            Text(
              bbCopy(context, 'تحقق من التوصيل من', 'Check delivery from'),
              style: bbText(17, colors.text, weight: 700),
            ),
            if (widget.repository case final repository?)
              CatalogRequest<List<Restaurant>>(
                load: repository.listRestaurants,
                builder: (context, restaurants) {
                  if (restaurants.isEmpty) {
                    return Text(
                      bbCopy(
                        context,
                        'لا توجد مطاعم متاحة.',
                        'No restaurants available.',
                      ),
                    );
                  }
                  return DropdownButton<String>(
                    isExpanded: true,
                    value: restaurantId,
                    hint: Text(
                      bbCopy(context, 'اختر مطعمًا', 'Choose a restaurant'),
                    ),
                    items: [
                      for (final restaurant in restaurants)
                        DropdownMenuItem(
                          value: restaurant.id,
                          child: Text(
                            restaurant.name.inContext(context),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: (value) => setState(() => restaurantId = value),
                  );
                },
              ),
            if (restaurantId case final id?) ...[
              Coverage(session: widget.session, restaurantId: id),
              Text(
                bbCopy(
                  context,
                  'رسوم التوصيل منفصلة عن الإجمالي التجريبي. يتطلب الطلب الفعلي عرض سعر جديدًا.',
                  'Delivery terms are separate from the demo total. A real order requires a new quote.',
                ),
                style: bbText(13, colors.secondary),
              ),
            ] else
              TextButton(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => DestinationScreen(session: widget.session),
                  ),
                ),
                child: Text(bbCopy(context, 'تغيير العنوان', 'Change address')),
              ),
          ],
        ),
      ),
    );
  }
}

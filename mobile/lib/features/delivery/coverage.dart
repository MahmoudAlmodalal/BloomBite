import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../identity/customer_session.dart';
import 'destination_screen.dart';

/// Current serviceability only. These amounts never price the preview cart.
class Coverage extends StatefulWidget {
  const Coverage({
    super.key,
    required this.session,
    required this.restaurantId,
  });
  final CustomerSession session;
  final String restaurantId;

  @override
  State<Coverage> createState() => _CoverageState();
}

class _CoverageState extends State<Coverage> {
  Future<AccountData?>? decision;

  @override
  void initState() {
    super.initState();
    subscribe();
  }

  void subscribe() {
    widget.session.destination.addListener(refresh);
    widget.session.addListener(refresh);
  }

  void unsubscribe(CustomerSession session) {
    session.destination.removeListener(refresh);
    session.removeListener(refresh);
  }

  @override
  void didUpdateWidget(Coverage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.session != oldWidget.session) {
      unsubscribe(oldWidget.session);
      subscribe();
      decision = null;
    } else if (widget.restaurantId != oldWidget.restaurantId) {
      decision = null;
    }
  }

  @override
  void dispose() {
    unsubscribe(widget.session);
    super.dispose();
  }

  void refresh() => setState(() => decision = null);

  Future<AccountData?> check() async {
    final session = widget.session;
    final destination = session.destination.value;
    if (destination == null) {
      // Resolving the default notifies this widget if one is available.
      await session.ensureDestination();
      return null;
    }
    final data = await session.coverage(widget.restaurantId, destination);
    if (data['eligible'] == false) return data;
    final money = RegExp(r'^(0|[1-9][0-9]{0,9})\.[0-9]{2}$');
    if (data['eligible'] != true ||
        !const {'merchant', 'platform'}.contains(data['mode']) ||
        !money.hasMatch(data['fee'] as String) ||
        !money.hasMatch(data['minimum_subtotal'] as String) ||
        !RegExp(r'^[A-Z]{3}$').hasMatch(data['currency'] as String)) {
      throw const FormatException('Invalid delivery terms');
    }
    return data;
  }

  Widget result(BuildContext context, AsyncSnapshot<AccountData?> snapshot) {
    if (snapshot.connectionState != ConnectionState.done) {
      return Text(
        bbCopy(context, 'جارٍ التحقق من التوصيل…', 'Checking delivery…'),
      );
    }
    if (snapshot.hasError) {
      final error = snapshot.error;
      if (error is AccountError && error.code == 'unroutable_point') {
        return Text(
          bbCopy(
            context,
            'حرّك الدبوس إلى مكان قريب من طريق يمكن الوصول إليه وأكّد الموقع مجددًا.',
            'Move the pin near an accessible road and confirm it again.',
          ),
        );
      }
      if (error is AccountError &&
          const {
            'address_changed',
            'address_not_found',
            'unconfirmed_destination',
          }.contains(error.code)) {
        return Text(
          bbCopy(
            context,
            'اختر الوجهة أو أكّدها مجددًا.',
            'Choose or confirm your destination again.',
          ),
        );
      }
      return Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 8,
        children: [
          Text(
            bbCopy(
              context,
              'تعذّر التحقق من التوصيل.',
              'Could not check delivery.',
            ),
          ),
          TextButton(
            onPressed: refresh,
            child: Text(bbCopy(context, 'إعادة المحاولة', 'Retry')),
          ),
        ],
      );
    }
    final data = snapshot.data;
    if (data == null) {
      return Text(
        bbCopy(
          context,
          'اختر الوجهة للتحقق من التوصيل.',
          'Choose a destination to check delivery.',
        ),
      );
    }
    if (data['eligible'] == false) {
      return Text(
        bbCopy(context, 'خارج نطاق التوصيل.', 'Outside the delivery area.'),
      );
    }
    final colors = BloomColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 4,
      children: [
        Text(
          data['mode'] == 'platform'
              ? bbCopy(context, 'التوصيل عبر المنصة', 'Platform delivery')
              : bbCopy(context, 'التوصيل عبر المطعم', 'Merchant delivery'),
          style: bbText(16, colors.brandText, weight: 800),
        ),
        Text(
          "${bbCopy(context, 'رسوم التوصيل', 'Delivery fee')} ${data['fee']} ${data['currency']}",
        ),
        Text(
          "${bbCopy(context, 'الحد الأدنى للطلب', 'Minimum order')} ${data['minimum_subtotal']} ${data['currency']}",
        ),
        TextButton(
          onPressed: refresh,
          child: Text(
            bbCopy(context, 'إعادة التحقق من التوصيل', 'Recheck delivery'),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (widget.session.destination.value case final destination?)
          Text(
            destination.name ?? bbCopy(context, 'موقع مؤكّد', 'Confirmed pin'),
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
          ),
        Semantics(
          liveRegion: true,
          child: FutureBuilder<AccountData?>(
            // Subscribe in the same frame, even when a stale address fails immediately.
            future: decision ??= check(),
            builder: result,
          ),
        ),
        TextButton(
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => DestinationScreen(session: widget.session),
            ),
          ),
          child: Text(bbCopy(context, 'تغيير العنوان', 'Change address')),
        ),
      ],
    );
  }
}

import 'package:material_ui/material_ui.dart';

import '../identity/customer_session.dart';
import 'destination.dart';
import 'position_native.dart'
    if (dart.library.js_interop) 'position_web.dart'
    as device;

class LocationAssistance extends StatefulWidget {
  const LocationAssistance({
    super.key,
    required this.session,
    required this.address,
    required this.onPin,
  });

  final CustomerSession session;
  final TextEditingController address;
  final void Function(double, double) onPin;

  @override
  State<LocationAssistance> createState() => _LocationAssistanceState();
}

typedef _Match = ({String label, double latitude, double longitude});

class _LocationAssistanceState extends State<LocationAssistance> {
  bool busy = false;
  bool locating = false;
  bool retrySearch = false;
  String? error;
  List<_Match> matches = [];

  String copy(String en, String ar) =>
      Localizations.localeOf(context).languageCode == 'en' ? en : ar;

  @override
  void dispose() {
    if (locating) device.cancel();
    super.dispose();
  }

  Future<void> search() async {
    setState(() {
      busy = true;
      error = null;
      matches = [];
      retrySearch = false;
    });
    try {
      final results = await widget.session.searchAddress(
        widget.address.text.trim(),
      );
      if (!mounted) return;
      matches = results.map((row) {
        final label = (row['label'] as String).trim();
        final lat = coordinate(row['latitude'] as String, 90);
        final lng = coordinate(row['longitude'] as String, 180);
        if (label.isEmpty || label.length > 250 || lat == null || lng == null) {
          throw const FormatException();
        }
        return (label: label, latitude: lat, longitude: lng);
      }).toList();
      if (matches.isEmpty) {
        error = copy(
          'No matches. Edit the address or place the pin manually.',
          'لا توجد نتائج. عدّل العنوان أو ضع الدبوس يدويًا.',
        );
      }
    } catch (_) {
      if (!mounted) return;
      retrySearch = true;
      error = copy(
        'Search unavailable. Retry or place the pin manually.',
        'البحث غير متاح. حاول مجددًا أو ضع الدبوس يدويًا.',
      );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> locate() async {
    setState(() {
      busy = true;
      locating = true;
      retrySearch = false;
      matches = [];
      error = null;
    });
    try {
      final (lat, lng) = await device.position().timeout(
        const Duration(seconds: 30),
      );
      if (!mounted) return;
      if (!lat.isFinite || !lng.isFinite || lat.abs() > 90 || lng.abs() > 180) {
        throw const FormatException();
      }
      widget.onPin(lat, lng);
    } catch (_) {
      if (!mounted) return;
      error = copy(
        'Location unavailable. Place the pin manually or try again.',
        'تعذّر تحديد موقعك. ضع الدبوس يدويًا أو حاول مجددًا.',
      );
    } finally {
      locating = false;
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          copy(
            'Location is optional. Use it once to place your delivery pin, or enter coordinates manually. You can change permission in settings.',
            'تحديد موقعك اختياري. استخدمه مرة لوضع دبوس التوصيل أو أدخل الإحداثيات يدويًا. يمكنك تغيير الإذن من الإعدادات.',
          ),
        ),
        Wrap(
          children: [
            TextButton.icon(
              onPressed: busy || widget.address.text.trim().isEmpty
                  ? null
                  : search,
              icon: const Icon(Icons.search),
              label: Text(
                retrySearch
                    ? copy('Retry search', 'إعادة البحث')
                    : copy('Search address', 'ابحث عن العنوان'),
              ),
            ),
            TextButton.icon(
              onPressed: busy ? null : locate,
              icon: const Icon(Icons.my_location),
              label: Text(copy('Use current location', 'استخدم موقعي الحالي')),
            ),
          ],
        ),
        for (final match in matches)
          ListTile(
            leading: const Icon(Icons.place_outlined),
            title: Text(match.label),
            onTap: () {
              widget.address.text = match.label;
              widget.onPin(match.latitude, match.longitude);
            },
          ),
        if (busy) const LinearProgressIndicator(),
        if (error != null) Semantics(liveRegion: true, child: Text(error!)),
      ],
    );
  }
}

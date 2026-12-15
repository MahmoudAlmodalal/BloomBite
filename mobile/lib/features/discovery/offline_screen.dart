import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_status.dart';

/// Figma 342:3835, 338:3017 and 336:809. No network check is performed.
class OfflineScreen extends StatelessWidget {
  const OfflineScreen({super.key, required this.preview});
  final bool preview;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arabic = Directionality.of(context) == TextDirection.rtl;
    final caption = bbCopy(
      context,
      'تأكد من اتصالك بالواي فاي أو بيانات الجوال وحاول مرة ثانية.',
      'Check your Wi-Fi or mobile data and try again.',
    );
    return BloomStatusPage(
      preview: preview,
      heading: bbCopy(
        context,
        'لا يوجد اتصال بالإنترنت',
        'No internet connection',
      ),
      caption: caption,
      accessibleCaption: bbCopy(
        context,
        'مثال تجريبي لشاشة انقطاع الاتصال. لم يتم فحص اتصال الجهاز.',
        'Offline preview. The device connection was not checked.',
      ),
      captionWidth: arabic ? 320 : null,
      captionMinHeight: arabic ? 40 : null,
      glyph: 'notices-${arabic ? 'ar' : 'en'}-dark-offline',
      footer: Container(
        height: preview ? 96 : 66,
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            stops: [0, .3],
            colors: [Colors.transparent, Colors.white],
          ),
        ),
        child: Align(
          alignment: Alignment.topCenter,
          child: SizedBox(
            width: double.infinity,
            height: 54,
            child: BloomAction(
              color: p.brand,
              shadow: bbBrandShadow,
              onTap: () =>
                  Navigator.of(context).popUntil((route) => route.isFirst),
              child: Center(
                child: Text(
                  bbCopy(context, 'إعادة المحاولة', 'Try again'),
                  style: bbText(16, Colors.white, weight: 700, line: 22),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import 'account_shell.dart';
import 'demo_addresses.dart';

String _addressArt(BuildContext context, String name) =>
    'addresses-${bbCopy(context, 'ar', 'en')}-dark-$name';

class AddressesScreen extends StatelessWidget {
  const AddressesScreen({super.key, required this.preview});

  final bool preview;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final map = bbCopy(context, 'عرض الخريطة التجريبية', 'View sample map');
    return AccountShell(
      preview: preview,
      title: bbCopy(context, 'عناوين تجريبية', 'Sample addresses'),
      topPadding: 18,
      reserveTitleSpace: true,
      lightTopWashAtStart: !p.dark,
      children: [
        _PreviewNotice(
          bbCopy(
            context,
            'هذه عناوين للمعاينة فقط. لا يمكنك اختيار عنوان أو حفظه هنا.',
            'Preview only. You can’t select or save an address here.',
          ),
        ),
        const SizedBox(height: 16),
        for (final address in DemoAddress.values) ...[
          _AddressCard(address),
          const SizedBox(height: 12),
        ],
        BloomAction(
          label: map,
          border: p.border,
          color: p.background,
          onTap: () => showBloomPage(
            context,
            (_) => AddressMapPreviewScreen(preview: preview),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 12),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              spacing: 8,
              children: [
                BloomGlyph('pin', size: 18, color: p.brandText),
                Flexible(
                  child: Text(
                    map,
                    textAlign: TextAlign.center,
                    style: bbText(14, p.text, weight: 700, line: 20),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _PreviewNotice extends StatelessWidget {
  const _PreviewNotice(this.message);

  final String message;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.wash,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Text(message, style: bbText(14, p.text, line: 20)),
    );
  }
}

class _AddressCard extends StatelessWidget {
  const _AddressCard(this.address);

  final DemoAddress address;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.background,
        border: Border.all(color: p.border),
        borderRadius: BorderRadius.circular(18),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 12,
        children: [
          Container(
            width: 42,
            height: 42,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: p.wash,
              borderRadius: BorderRadius.circular(14),
            ),
            child: BloomGlyph(
              _addressArt(context, address.name),
              size: 20,
              color: p.brandText,
            ),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 4,
              children: [
                Text(
                  address.title(context),
                  style: bbText(16, p.text, weight: 700, line: 22),
                ),
                Text(
                  address.fullLabel(context),
                  style: bbText(13, p.secondary, line: 18),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class AddressMapPreviewScreen extends StatelessWidget {
  const AddressMapPreviewScreen({super.key, required this.preview});

  final bool preview;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final address = DemoAddress.home;
    return AccountShell(
      preview: preview,
      title: bbCopy(context, 'خريطة تجريبية', 'Sample map'),
      topPadding: 18,
      reserveTitleSpace: true,
      children: [
        _PreviewNotice(
          bbCopy(
            context,
            'هذه رسمة للمعاينة فقط. لا يتم استخدام موقعك.',
            'This illustration is for preview only. Your location isn’t used.',
          ),
        ),
        const SizedBox(height: 16),
        ClipRRect(
          borderRadius: BorderRadius.circular(20),
          child: SizedBox(
            height: 210,
            child: Stack(
              alignment: Alignment.center,
              fit: StackFit.expand,
              children: [
                SvgPicture.asset(
                  'assets/figma/home-icons/${ar && !p.dark ? 'addresses-ar-light-map' : _addressArt(context, 'map')}.svg',
                  fit: BoxFit.cover,
                  semanticsLabel: bbCopy(
                    context,
                    'رسمة لخريطة تجريبية',
                    'Illustration of a sample map',
                  ),
                ),
                Center(
                  child: BloomGlyph(
                    _addressArt(context, 'mapPin'),
                    size: 46,
                    color: p.brand,
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        _AddressCard(address),
      ],
    );
  }
}

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';

/// Local onboarding previews. Neither screen looks up an address or location.
class WelcomeLocation extends StatelessWidget {
  const WelcomeLocation({
    super.key,
    required this.addresses,
    this.signIn,
    this.outside = false,
    this.preview = true,
  });

  final bool outside, preview;
  final WidgetBuilder addresses;
  final WidgetBuilder? signIn;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    final map = bbCopy(context, 'عرض عناوين تجريبية', 'View sample addresses');
    final title = outside
        ? bbCopy(context, 'معاينة التغطية', 'Coverage preview')
        : bbCopy(context, 'معاينة الموقع', 'Location preview');
    final heading = outside
        ? bbCopy(context, 'لم يتم فحص التغطية', 'No coverage check was run')
        : bbCopy(
            context,
            'تصفّح بدون مشاركة موقعك',
            'Browse without sharing your location',
          );
    final body = outside
        ? bbCopy(
            context,
            'هذه شاشة تجريبية. لا تتحقق من توفر التوصيل ولا ترسل تنبيهات.',
            'This is a sample screen. It doesn’t check delivery availability or send alerts.',
          )
        : bbCopy(
            context,
            'لا تطلب هذه النسخة التجريبية إذن الموقع ولا تفحص توفر التوصيل.',
            'This demo doesn’t request your location or check delivery availability.',
          );
    void openAddresses() => showBloomPage(context, addresses);
    return BloomPage(
      child: Column(
        children: [
          BloomPageTitle(
            title: title,
            preview: preview,
            backGlyph: 'onboarding-ar-dark-back',
            flipBack: ar,
            reserveBackSpace: true,
            height: 64,
            buttonSize: 44,
            titleSize: 20,
            backRadius: 16,
          ),
          Expanded(
            child: LayoutBuilder(
              builder: (context, viewport) {
                final wide = viewport.maxWidth >= 620;
                final compact =
                    viewport.maxHeight < 400 || viewport.maxWidth < 320;
                final illustration = SizedBox.square(
                  dimension: compact ? 150 : 190,
                  child: FittedBox(
                    child: SizedBox.square(
                      dimension: 190,
                      child: _LocationArtwork(outside: outside, arabic: ar),
                    ),
                  ),
                );
                final details = Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Semantics(
                      header: true,
                      child: Text(
                        heading,
                        textAlign: wide ? TextAlign.start : TextAlign.center,
                        style: bbText(
                          compact ? 20 : (wide ? 26 : 22),
                          p.text,
                          weight: 800,
                          line: compact ? 26 : (wide ? 34 : 28),
                        ),
                      ),
                    ),
                    SizedBox(height: compact ? 8 : 10),
                    Text(
                      body,
                      textAlign: wide ? TextAlign.start : TextAlign.center,
                      style: bbText(14, p.secondary, line: compact ? 19 : 21),
                    ),
                    SizedBox(height: compact ? 14 : 22),
                    _LocationAction(
                      label: map,
                      onTap: openAddresses,
                      primary: outside,
                      compact: compact,
                    ),
                    if (!outside && signIn != null) ...[
                      SizedBox(height: compact ? 8 : 10),
                      _LocationAction(
                        label: bbCopy(
                          context,
                          'متابعة إلى تسجيل الدخول التجريبي',
                          'Continue to demo sign-in',
                        ),
                        onTap: () => showBloomPage(context, signIn!),
                        primary: true,
                        compact: compact,
                      ),
                    ],
                  ],
                );
                return SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(minHeight: viewport.maxHeight),
                    child: Center(
                      child: Padding(
                        padding: EdgeInsets.symmetric(
                          vertical: compact ? 8 : 20,
                        ),
                        child: ConstrainedBox(
                          constraints: BoxConstraints(
                            maxWidth: wide ? 720 : 430,
                          ),
                          child: Container(
                            width: double.infinity,
                            padding: EdgeInsets.all(
                              compact ? 16 : (wide ? 30 : 18),
                            ),
                            decoration: BoxDecoration(
                              color: p.card,
                              border: Border.all(color: p.border),
                              borderRadius: BorderRadius.circular(28),
                              boxShadow: bbShadow,
                            ),
                            child: wide
                                ? Row(
                                    spacing: compact ? 22 : 30,
                                    children: [
                                      illustration,
                                      Expanded(child: details),
                                    ],
                                  )
                                : Column(
                                    mainAxisSize: MainAxisSize.min,
                                    spacing: compact ? 12 : 16,
                                    children: [illustration, details],
                                  ),
                          ),
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

class _LocationAction extends StatelessWidget {
  const _LocationAction({
    required this.label,
    required this.onTap,
    required this.primary,
    required this.compact,
  });

  final String label;
  final VoidCallback onTap;
  final bool primary, compact;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final fill = p.dark ? const Color(0xFFC71009) : p.brand;
    return BloomAction(
      label: label,
      onTap: onTap,
      color: primary ? fill : p.background,
      border: primary ? null : p.border,
      radius: 16,
      child: Padding(
        padding: EdgeInsets.symmetric(
          vertical: compact ? 11 : 13,
          horizontal: 10,
        ),
        child: Text(
          label,
          textAlign: TextAlign.center,
          style: bbText(
            14,
            primary ? Colors.white : p.text,
            weight: 700,
            line: 22,
          ),
        ),
      ),
    );
  }
}

class _LocationArtwork extends StatelessWidget {
  const _LocationArtwork({required this.outside, required this.arabic});
  final bool outside, arabic;

  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final dots = arabic
        ? const [
            (22.0, 40.0, 10.0),
            (160.0, 58.0, 8.0),
            (150.0, 150.0, 12.0),
            (30.0, 150.0, 7.0),
          ]
        : const [
            (158.0, 40.0, 10.0),
            (22.0, 58.0, 8.0),
            (28.0, 150.0, 12.0),
            (153.0, 150.0, 7.0),
          ];
    return ExcludeSemantics(
      child: Stack(
        alignment: Alignment.center,
        children: [
          Container(
            decoration: BoxDecoration(
              color: p.wash.withValues(alpha: .5),
              shape: BoxShape.circle,
            ),
          ),
          Container(
            width: 140,
            height: 140,
            decoration: BoxDecoration(color: p.wash, shape: BoxShape.circle),
          ),
          Container(
            width: 84,
            height: 84,
            decoration: BoxDecoration(
              color: p.background,
              shape: BoxShape.circle,
              boxShadow: const [
                BoxShadow(
                  color: Color(0x2eed0800),
                  blurRadius: 24,
                  offset: Offset(0, 10),
                ),
              ],
            ),
            child: Center(
              child: BloomGlyph(
                'onboarding-${arabic ? 'ar-dark' : 'en'}-${outside ? 'map' : 'pin'}',
                size: 42,
                color: p.brand,
              ),
            ),
          ),
          for (final (x, y, d) in dots)
            Positioned(
              left: x,
              top: y,
              width: d,
              height: d,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: p.brand.withValues(alpha: .35),
                  shape: BoxShape.circle,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';

class AccountShell extends StatelessWidget {
  const AccountShell({
    super.key,
    required this.preview,
    required this.title,
    required this.children,
    this.topPadding = 6,
    this.footer,
    this.footerIcon,
    this.onFooter,
    this.backGlyph = 'coupons-back',
    this.lightTopWashAtStart = false,
    this.reserveTitleSpace = false,
  });
  final bool preview, lightTopWashAtStart, reserveTitleSpace;
  final String title, backGlyph;
  final List<Widget> children;
  final double topPadding;
  final String? footer;
  final Widget? footerIcon;
  final VoidCallback? onFooter;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return BloomPage(
      child: ScrollConfiguration(
        behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
        child: Stack(
          children: [
            Column(
              children: [
                BloomPageTitle(
                  title: title,
                  preview: preview,
                  backGlyph: backGlyph,
                  flipBack: Directionality.of(context) == TextDirection.rtl,
                  height: 64,
                  titleSize: 20,
                  buttonSize: 44,
                  reserveBackSpace: reserveTitleSpace,
                  backRadius: 16,
                  backColor: p.background,
                  buttonShadow: bbShadow,
                ),
                Expanded(
                  child: Builder(
                    builder: (context) {
                      final list = ListView(
                        padding: EdgeInsets.fromLTRB(
                          20,
                          topPadding,
                          20,
                          footer == null ? 32 : 115,
                        ),
                        children: children,
                      );
                      return lightTopWashAtStart
                          ? BloomLightTopWash(atStart: true, child: list)
                          : list;
                    },
                  ),
                ),
              ],
            ),
            if (footer != null)
              Positioned(
                left: 0,
                right: 0,
                bottom: 0,
                child: Container(
                  height: preview ? 96 : 76,
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
                  decoration: BoxDecoration(
                    color: p.dark || lightTopWashAtStart ? null : Colors.white,
                    gradient: p.dark || lightTopWashAtStart
                        ? LinearGradient(
                            colors: [
                              Colors.white.withValues(alpha: 0),
                              Colors.white,
                            ],
                            stops: lightTopWashAtStart
                                ? const [.12, .19]
                                : const [0, .3],
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                          )
                        : null,
                  ),
                  child: Align(
                    alignment: Alignment.topCenter,
                    child: SizedBox(
                      height: 54,
                      width: double.infinity,
                      child: BloomAction(
                        color: p.brand,
                        shadow: bbBrandShadow,
                        onTap: onFooter,
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          spacing: 8,
                          children: [
                            Text(
                              footer!,
                              style: bbText(
                                16,
                                Colors.white,
                                weight: 700,
                                line: 22,
                              ),
                            ),
                            ?footerIcon,
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class AccountFixtureField extends StatelessWidget {
  const AccountFixtureField({
    super.key,
    required this.label,
    required this.value,
    this.dim = false,
    this.borderColor,
    this.valueDirection,
  });
  final String label, value;
  final bool dim;
  final Color? borderColor;
  final TextDirection? valueDirection;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 8,
      children: [
        Text(label, style: bbText(14, p.text, weight: 700, line: 20)),
        Container(
          height: 52,
          alignment: AlignmentDirectional.centerStart,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          decoration: BoxDecoration(
            color: p.background,
            border: Border.all(
              color: borderColor ?? p.border,
              width: borderColor == null ? 1 : 1.5,
            ),
            borderRadius: BorderRadius.circular(16),
          ),
          child: Text(
            value,
            textDirection: valueDirection,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: bbText(14, dim ? p.muted : p.text, line: 20),
          ),
        ),
      ],
    );
  }
}

class AccountFixtureSwitch extends StatelessWidget {
  const AccountFixtureSwitch({super.key, required this.checked});
  final bool checked;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Semantics(
      toggled: checked,
      enabled: false,
      child: Container(
        height: 26,
        width: 46,
        padding: const EdgeInsets.symmetric(horizontal: 3),
        alignment: checked
            ? AlignmentDirectional.centerEnd
            : AlignmentDirectional.centerStart,
        decoration: BoxDecoration(
          color: checked ? p.brand : p.border,
          borderRadius: BorderRadius.circular(99),
        ),
        child: Container(
          width: 20,
          height: 20,
          decoration: BoxDecoration(
            color: p.background,
            shape: BoxShape.circle,
          ),
        ),
      ),
    );
  }
}

class AccountFixtureRadio extends StatelessWidget {
  const AccountFixtureRadio({
    super.key,
    required this.selected,
    this.size = 22,
  });
  final bool selected;
  final double size;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: p.background,
        border: Border.all(
          color: selected ? p.brand : p.border,
          width: selected ? 6 : 1,
        ),
      ),
    );
  }
}

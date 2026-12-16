import 'dart:math' as math;

import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';
import '../../design/bloom_page.dart';
import '../home/home_feed.dart';

Color _mode(BuildContext c, int light, int dark) =>
    Color(BloomColors.of(c).dark ? dark : light);
Color _surface(BuildContext c) => _mode(c, 0xFFF6F7F8, 0xFF15181E);
Color _edge(BuildContext c) => _mode(c, 0xFFECEEF1, 0xFF20242B);
Color _green(BuildContext c) => _mode(c, 0xFF008536, 0xFF6EE7A0);
Color _greenWash(BuildContext c) => _mode(c, 0xFFECFBF2, 0xFF0F2A1C);
Color _gold(BuildContext c) => _mode(c, 0xFFA34700, 0xFFF5C46B);
Color _blue(BuildContext c) => _mode(c, 0xFF154DFF, 0xFF8AB4FF);
Color _blueWash(BuildContext c) => _mode(c, 0xFFEDF4FE, 0xFF142036);
const _gallery = [
  'restaurant-wings.jpg',
  'kitchen-souad.jpg',
  'offer-pizza.jpg',
  'kitchen-mohammad.jpg',
  'restaurant-ramen.png',
];

Widget _glyph(BuildContext context, String key, double size, [Color? color]) =>
    BloomGlyph(
      'restaurant-info-${bbCopy(context, 'ar', 'en')}-$key',
      size: size,
      color:
          color ??
          (BloomColors.of(context).dark
              ? null
              : switch (key) {
                  'aboutBack' ||
                  'reviewBack' ||
                  'share' => BloomColors.of(context).text,
                  'heart' ||
                  'clock' ||
                  'box' ||
                  'bike' ||
                  'wallet' ||
                  'pin' ||
                  'store' => BloomColors.of(context).brand,
                  'check' || 'verified' || 'verifiedSmall' => _green(context),
                  'hygiene' || 'trust' => _blue(context),
                  'safe' => _gold(context),
                  'sort' ||
                  'flag' ||
                  'thumb' ||
                  'image' ||
                  'chipStar' ||
                  'down' => BloomColors.of(context).muted,
                  _ => null,
                }),
    );

Widget _photo(String file, {double radius = 16}) => ClipRRect(
  borderRadius: BorderRadius.circular(radius),
  child: Image.asset(
    '$homeArt$file',
    width: 64,
    height: 64,
    fit: BoxFit.cover,
    excludeFromSemantics: true,
  ),
);

Text _text(
  BuildContext context,
  String text, {
  double size = 14,
  Color? color,
  int weight = 400,
  TextDirection? direction,
}) => Text(
  text,
  style: bbText(
    size,
    color ?? BloomColors.of(context).text,
    weight: weight,
    line: size + (size >= 14 ? 6 : 4),
  ),
  textDirection: direction,
);

/// Sample note shown on both sections so fixture details and reviews are not
/// mistaken for a real restaurant.
Widget _sampleNote(BuildContext context, String text) {
  final p = BloomColors.of(context);
  return DecoratedBox(
    decoration: BoxDecoration(
      color: p.wash,
      borderRadius: BorderRadius.circular(16),
    ),
    child: Padding(
      padding: const EdgeInsets.all(14),
      child: Text(text, style: bbText(13, p.text, weight: 700, line: 19)),
    ),
  );
}

enum _ReviewFilter { all, photos, five, four, lowest }

class _SampleReview {
  const _SampleReview({
    required this.stars,
    required this.daysAgo,
    required this.helpful,
    required this.photos,
    required this.reply,
  });
  final int stars, daysAgo, helpful;
  final bool photos, reply;
}

const _sampleReviews = [
  _SampleReview(stars: 5, daysAgo: 2, helpful: 24, photos: true, reply: false),
  _SampleReview(stars: 4, daysAgo: 3, helpful: 22, photos: false, reply: true),
];

/// Light About 188:775 / 357:3408 and Reviews 180:963 / 357:3536.
/// Dark About 338:3174 / 342:4028 and Reviews 338:3302 / 342:4156.
/// The Menu, Reviews and About tabs behave the same in every variant: Menu
/// returns to the restaurant menu and the other two switch sections in place.
class RestaurantInfoScreen extends StatefulWidget {
  const RestaurantInfoScreen({
    super.key,
    required this.preview,
    this.reviews = false,
  });
  final bool preview, reviews;

  @override
  State<RestaurantInfoScreen> createState() => _RestaurantInfoScreenState();
}

class _RestaurantInfoScreenState extends State<RestaurantInfoScreen> {
  late bool _reviews = widget.reviews;
  _ReviewFilter _filter = _ReviewFilter.all;
  bool _newestFirst = true;

  bool _matches(_SampleReview review) => switch (_filter) {
    _ReviewFilter.all => true,
    _ReviewFilter.photos => review.photos,
    _ReviewFilter.five => review.stars == 5,
    _ReviewFilter.four => review.stars == 4,
    _ReviewFilter.lowest =>
      review.stars == _sampleReviews.map((r) => r.stars).reduce(math.min),
  };

  @override
  Widget build(BuildContext context) {
    void menu() => Navigator.of(context).maybePop();

    final headerTitle = Semantics(
      header: true,
      child: _text(
        context,
        _reviews
            ? bbCopy(context, 'تقييمات العملاء', 'Customer reviews')
            : bbCopy(context, 'عن المطعم', 'About'),
        size: 17,
        weight: 700,
      ),
    );

    return BloomPage(
      child: ScrollConfiguration(
        behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
        child: Stack(
          children: [
            Column(
              children: [
                if (widget.preview) const BloomPreviewStatus(),
                const SizedBox(height: 8),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  child: Row(
                    spacing: 12,
                    children: [
                      SizedBox.square(
                        dimension: 42,
                        child: BloomAction(
                          radius: 99,
                          border: _edge(context),
                          label: bbCopy(context, 'رجوع', 'Back'),
                          onTap: menu,
                          child: Center(
                            child: _glyph(
                              context,
                              _reviews ? 'reviewBack' : 'aboutBack',
                              20,
                            ),
                          ),
                        ),
                      ),
                      Expanded(child: headerTitle),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 20),
                  child: Row(
                    spacing: 4,
                    children: [
                      for (final (i, title) in [
                        bbCopy(context, 'قائمة الطعام', 'Menu'),
                        bbCopy(context, 'التقييمات', 'Reviews'),
                        bbCopy(context, 'عن المطعم', 'About'),
                      ].indexed)
                        Expanded(
                          child: _InfoTab(
                            title: title,
                            selected: i == (_reviews ? 1 : 2),
                            onTap: switch (i) {
                              0 => menu,
                              1 =>
                                _reviews
                                    ? null
                                    : () => setState(() => _reviews = true),
                              _ =>
                                _reviews
                                    ? () => setState(() => _reviews = false)
                                    : null,
                            },
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                Divider(height: 1, thickness: 1, color: _edge(context)),
                Expanded(
                  child: ListView(
                    padding: EdgeInsets.fromLTRB(
                      20,
                      _reviews ? 12 : 16,
                      20,
                      48,
                    ),
                    children: _reviews
                        ? _reviewsContent(context)
                        : const [_AboutDetails()],
                  ),
                ),
              ],
            ),
            if (widget.preview) const BloomHomeIndicator(),
          ],
        ),
      ),
    );
  }

  List<Widget> _reviewsContent(BuildContext context) {
    final p = BloomColors.of(context);
    final dark = p.dark;
    final visible = _sampleReviews.where(_matches).toList()
      ..sort(
        (a, b) => _newestFirst
            ? a.daysAgo.compareTo(b.daysAgo)
            : b.daysAgo.compareTo(a.daysAgo),
      );
    return [
      _sampleNote(
        context,
        bbCopy(
          context,
          'التقييمات والصور هنا أمثلة تجريبية للمعاينة، وليست من زبائن حقيقيين.',
          'These reviews and photos are samples for preview, not from real customers.',
        ),
      ),
      const SizedBox(height: 20),
      const _RatingSummary(),
      const _ReviewHighlights(),
      const _ReviewGallery(),
      Padding(
        padding: const EdgeInsets.only(top: 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 20,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              spacing: 5,
              children: [
                Flexible(
                  child: _text(
                    context,
                    bbCopy(context, 'آراء العملاء', 'Customer reviews'),
                    size: 20,
                    weight: 700,
                  ),
                ),
                BloomAction(
                  radius: 99,
                  color: _surface(context),
                  onTap: () => setState(() => _newestFirst = !_newestFirst),
                  child: Container(
                    height: 24,
                    padding: const EdgeInsets.symmetric(horizontal: 7),
                    child: Row(
                      spacing: 4,
                      children: [
                        _glyph(context, 'sort', 14),
                        _text(
                          context,
                          _newestFirst
                              ? bbCopy(context, 'الأحدث أولاً', 'Newest first')
                              : bbCopy(context, 'الأقدم أولاً', 'Oldest first'),
                          size: 12,
                          color: p.secondary,
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
            SizedBox(
              height: 30,
              child: ListView(
                scrollDirection: Axis.horizontal,
                children: [
                  Row(
                    spacing: 8,
                    children: [
                      for (final (filter, title, glyph) in [
                        (
                          _ReviewFilter.all,
                          bbCopy(context, 'الكل', 'All'),
                          null,
                        ),
                        (
                          _ReviewFilter.photos,
                          bbCopy(context, 'مع صور', 'With photos'),
                          'image',
                        ),
                        (
                          _ReviewFilter.five,
                          bbCopy(context, '5 نجوم', '5 stars'),
                          'chipStar',
                        ),
                        (
                          _ReviewFilter.four,
                          bbCopy(context, '4 نجوم', '4 stars'),
                          'chipStar',
                        ),
                        (
                          _ReviewFilter.lowest,
                          bbCopy(context, 'الأقل تقييماً', 'Lowest rated'),
                          null,
                        ),
                      ])
                        BloomAction(
                          radius: 99,
                          color: _filter == filter
                              ? p.brand
                              : _surface(context),
                          border: _filter == filter ? null : _edge(context),
                          selected: _filter == filter,
                          onTap: () => setState(() => _filter = filter),
                          child: Container(
                            height: 30,
                            padding: EdgeInsets.symmetric(
                              horizontal: dark ? 14 : 11,
                            ),
                            child: Row(
                              spacing: 4,
                              children: [
                                if (glyph != null)
                                  _glyph(
                                    context,
                                    glyph,
                                    14,
                                    _filter == filter && !dark
                                        ? p.background
                                        : null,
                                  ),
                                _text(
                                  context,
                                  title,
                                  size: 12,
                                  weight: 700,
                                  color: _filter == filter
                                      ? p.background
                                      : p.secondary,
                                ),
                              ],
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
            for (final review in visible) _ReviewCard(review: review),
            Container(
              padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 12),
              decoration: BoxDecoration(
                color: _blueWash(context),
                borderRadius: BorderRadius.circular(16),
              ),
              child: Row(
                spacing: 8,
                children: [
                  _glyph(context, 'trust', 18),
                  Expanded(
                    child: _text(
                      context,
                      bbCopy(
                        context,
                        'التقييم متاح فقط للزبائن اللي استلموا طلبهم، عشان تكون كل التقييمات حقيقية.',
                        'Only customers who received their order can review, so all reviews are real.',
                      ),
                      size: 12,
                      color: _blue(context),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    ];
  }
}

class _InfoTab extends StatelessWidget {
  const _InfoTab({required this.title, required this.selected, this.onTap});
  final String title;
  final bool selected;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return Container(
      height: 33,
      decoration: BoxDecoration(
        border: Border(
          bottom: BorderSide(
            color: selected ? p.brand : _edge(context),
            width: selected ? 3 : 2,
          ),
        ),
      ),
      child: BloomAction(
        onTap: onTap,
        selected: selected,
        radius: 6,
        child: Center(
          child: _text(
            context,
            title,
            color: selected ? p.brandText : p.muted,
            weight: selected ? 700 : 400,
          ),
        ),
      ),
    );
  }
}

class _AboutDetails extends StatelessWidget {
  const _AboutDetails();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final ar = Directionality.of(context) == TextDirection.rtl;
    // The Arabic Light source uses the mirrored Light map layout. Keep the
    // map pin as a separate overlay so its glyph is not mirrored.
    final map = SvgPicture.asset(
      'assets/figma/home-icons/restaurant-info-${p.dark ? (ar ? 'ar-map' : 'en-map') : 'en-light-map'}.svg',
      fit: BoxFit.cover,
      semanticsLabel: bbCopy(
        context,
        'رسم توضيحي لموقع المطعم',
        'Illustration of the restaurant location',
      ),
    );
    final facts = [
      (
        'clock',
        bbCopy(context, 'ساعات العمل', 'Opening hours'),
        bbCopy(
          context,
          'يومياً ١٢:٠٠ م – ١١:٣٠ م',
          'Daily 12:00 PM – 11:30 PM',
        ),
      ),
      (
        'box',
        bbCopy(context, 'الحد الأدنى للطلب', 'Minimum order'),
        bbCopy(context, '٢٥ ₪', '₪25'),
      ),
      (
        'bike',
        bbCopy(context, 'التوصيل', 'Delivery'),
        bbCopy(
          context,
          'مجاني فوق ٥٠ ₪  •  ٢٠–٣٠ دقيقة',
          'Free over ₪50  •  20–30 min',
        ),
      ),
      (
        'wallet',
        bbCopy(context, 'طرق الدفع', 'Payment methods'),
        bbCopy(context, 'كاش عند الاستلام، بطاقة', 'Cash on delivery, card'),
      ),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 20,
      children: [
        _sampleNote(
          context,
          bbCopy(
            context,
            'بيانات هذا المطعم تجريبية للمعاينة فقط. الاتصال والخرائط والإبلاغ غير متاحة في النسخة التجريبية.',
            'This restaurant is a sample for preview only. Calling, maps and reporting aren’t available in the demo.',
          ),
        ),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 12,
          children: [
            _photo('restaurant-ramen.png', radius: 20),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 2,
                children: [
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: AlignmentDirectional.centerStart,
                    child: Row(
                      spacing: 6,
                      children: [
                        _text(
                          context,
                          bbCopy(context, 'سامبورو رامن', 'Samboro Ramen'),
                          size: 20,
                          weight: 700,
                        ),
                        _pill(
                          context,
                          bbCopy(context, 'مفتوح الآن', 'Open now'),
                          paint: _greenWash(context),
                          ink: _green(context),
                        ),
                      ],
                    ),
                  ),
                  _text(
                    context,
                    bbCopy(
                      context,
                      'ياباني • رامن • نودلز',
                      'Japanese • Ramen • Noodles',
                    ),
                    size: 12,
                    color: p.muted,
                  ),
                  Row(
                    spacing: 5,
                    children: [
                      _glyph(context, ar ? 'identityStar' : 'summaryStar', 13),
                      _text(
                        context,
                        bbCopy(
                          context,
                          '٤٫٧ (٣٫٢ ألف تقييم)',
                          '4.7 (3.2K reviews)',
                        ),
                        size: 12,
                        color: p.secondary,
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
        _text(
          context,
          bbCopy(
            context,
            'مطبخ ياباني عائلي بيقدّم رامن طازة بمرق مطهو على نار هادية ١٢ ساعة، وجيوزا بتنحضّر باليد كل يوم.',
            'A family Japanese kitchen serving fresh ramen in broth slow-cooked for 12 hours, and gyoza handmade daily.',
          ),
          color: p.secondary,
        ),
        _InfoPanel(
          child: Column(
            spacing: 14,
            children: [
              for (final (icon, label, value) in facts)
                Row(
                  spacing: 12,
                  children: [
                    Container(
                      width: 36,
                      height: 36,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: p.background,
                      ),
                      child: _glyph(context, icon, 18),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          _text(context, label, size: 12, color: p.muted),
                          _text(context, value, weight: 700),
                        ],
                      ),
                    ),
                  ],
                ),
            ],
          ),
        ),
        _InfoPanel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            spacing: 10,
            children: [
              Row(
                spacing: 8,
                children: [
                  _text(
                    context,
                    bbCopy(context, 'الموقع', 'Location'),
                    size: 17,
                    weight: 700,
                  ),
                  _glyph(context, 'pin', 18),
                ],
              ),
              ClipRRect(
                borderRadius: BorderRadius.circular(16),
                child: SizedBox(
                  height: 110,
                  child: Stack(
                    alignment: Alignment.topCenter,
                    children: [
                      Positioned.fill(
                        child: ColoredBox(
                          color: _mode(context, 0xFFF0F1F3, 0xFF22262E),
                          child: ar && !p.dark
                              ? Transform.flip(flipX: true, child: map)
                              : map,
                        ),
                      ),
                      Positioned(
                        top: 30,
                        child: Container(
                          width: 34,
                          height: 34,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: p.brand,
                            border: Border.all(color: p.background, width: 2),
                          ),
                          child: _glyph(
                            context,
                            'mapPin',
                            18,
                            p.dark ? null : Colors.white,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              _text(
                context,
                bbCopy(
                  context,
                  'حي الرمال، شارع عمر المختار، مقابل حديقة الجندي',
                  'Al Rimal, Omar Al Mukhtar St., opposite Al Jundi Park',
                ),
                color: p.secondary,
                size: p.dark ? 14 : 13,
              ),
              _text(
                context,
                bbCopy(context, '١٫٢ كم عنك', '1.2 km away'),
                color: p.muted,
                size: 12,
              ),
            ],
          ),
        ),
        Row(
          spacing: 8,
          children: [
            for (final (title, icon, paint, ink) in [
              (
                bbCopy(context, 'طلبات موثّقة', 'Verified orders'),
                'verified',
                _greenWash(context),
                _green(context),
              ),
              (
                bbCopy(context, 'نظافة ممتازة', 'Excellent hygiene'),
                'hygiene',
                _blueWash(context),
                _blue(context),
              ),
              (
                bbCopy(context, 'تغليف آمن', 'Safe packaging'),
                'safe',
                _mode(context, 0xFFFFF9E9, 0xFF2B2210),
                _gold(context),
              ),
            ])
              Expanded(
                child: Container(
                  height: 68,
                  padding: const EdgeInsets.fromLTRB(3, 12, 3, 6),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(16),
                    color: paint,
                  ),
                  child: Column(
                    spacing: 6,
                    children: [
                      _glyph(context, icon, 22),
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        child: _text(
                          context,
                          title,
                          color: ink,
                          size: 12,
                          weight: 700,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

class _InfoPanel extends StatelessWidget {
  const _InfoPanel({required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(17),
    decoration: BoxDecoration(
      color: _surface(context),
      borderRadius: BorderRadius.circular(24),
    ),
    child: child,
  );
}

Widget _pill(
  BuildContext context,
  String label, {
  required Color paint,
  required Color ink,
  String? icon,
  String? count,
  double height = 24,
}) => Container(
  height: height,
  padding: const EdgeInsets.symmetric(horizontal: 8),
  decoration: BoxDecoration(
    color: paint,
    borderRadius: BorderRadius.circular(99),
  ),
  child: Row(
    mainAxisSize: MainAxisSize.min,
    spacing: 5,
    children: [
      if (icon != null) _glyph(context, icon, 14),
      _text(context, label, color: ink, size: 12, weight: 700),
      if (count != null)
        _text(context, count, color: BloomColors.of(context).muted, size: 12),
    ],
  ),
);

Widget _stars(BuildContext context, {int count = 5, bool small = false}) =>
    Semantics(
      label: bbCopy(context, '$count من 5 نجوم', '$count out of 5 stars'),
      image: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 3,
        children: [
          for (var i = 0; i < 5; i++)
            _glyph(
              context,
              small ? 'smallStar' : 'star',
              small ? 13 : 16,
              i < count ? null : _mode(context, 0xFFE5E7EB, 0xFF2A2E37),
            ),
        ],
      ),
    );

class _RatingSummary extends StatelessWidget {
  const _RatingSummary();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    return _InfoPanel(
      child: Row(
        spacing: 16,
        children: [
          SizedBox(
            width: 92,
            child: Column(
              spacing: 2,
              children: [
                _text(
                  context,
                  '4,7',
                  size: 28,
                  weight: 800,
                  direction: TextDirection.ltr,
                ),
                _stars(context),
                _text(
                  context,
                  bbCopy(context, '3,2 ألف تقييم', '3.2K reviews'),
                  color: p.muted,
                  size: 12,
                ),
              ],
            ),
          ),
          Expanded(
            child: Column(
              spacing: 6,
              children: [
                for (final (number, percent, width) in [
                  (5, 82, 123.0),
                  (4, 10, 15.0),
                  (3, 5, 7.5),
                  (2, 2, 5.0),
                  (1, 1, 5.0),
                ])
                  Row(
                    spacing: 6,
                    children: [
                      _text(
                        context,
                        '$number',
                        color: p.secondary,
                        size: 12,
                        weight: 700,
                      ),
                      _glyph(context, 'summaryStar', 12),
                      Expanded(
                        child: Container(
                          height: 8,
                          clipBehavior: Clip.antiAlias,
                          decoration: BoxDecoration(
                            color: _mode(context, 0xFFF0F1F3, 0xFF22262E),
                            borderRadius: BorderRadius.circular(99),
                          ),
                          child: Align(
                            alignment: AlignmentDirectional.centerStart,
                            child: FractionallySizedBox(
                              widthFactor: width / 144,
                              child: Container(
                                decoration: BoxDecoration(
                                  color: const Color(0xFFF59E0B),
                                  borderRadius: BorderRadius.circular(99),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                      SizedBox(
                        width: 30,
                        child: _text(
                          context,
                          '$percent${bbCopy(context, '٪', '%')}',
                          color: p.muted,
                          size: 12,
                        ),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ReviewHighlights extends StatelessWidget {
  const _ReviewHighlights();
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 20),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 10,
      children: [
        _text(
          context,
          bbCopy(context, 'شو عجب الزبائن؟', 'What customers loved'),
          size: 17,
          weight: 700,
        ),
        Wrap(
          spacing: 8,
          runSpacing: 10,
          children: [
            for (final (title, count) in [
              (
                bbCopy(context, 'طعام لذيذ', 'Delicious food'),
                bbCopy(context, '1,2 ألف', '1.2K'),
              ),
              (bbCopy(context, 'تغليف ممتاز', 'Great packaging'), '435'),
              (bbCopy(context, 'توصيل سريع', 'Fast delivery'), '754'),
              (bbCopy(context, 'جودة عالية', 'High quality'), '234'),
            ])
              _pill(
                context,
                title,
                count: count,
                icon: 'check',
                paint: _greenWash(context),
                ink: _green(context),
                height: 28,
              ),
          ],
        ),
      ],
    ),
  );
}

class _ReviewGallery extends StatelessWidget {
  const _ReviewGallery();
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final arLight = !p.dark && Directionality.of(context) == TextDirection.rtl;
    final overflowCount = _text(
      context,
      '+44',
      size: 17,
      weight: 700,
      color: p.background,
      direction: TextDirection.ltr,
    );
    return Padding(
      padding: const EdgeInsets.only(top: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 10,
        children: [
          _text(
            context,
            bbCopy(context, 'صور الزبائن', 'Customer photos'),
            size: 17,
            weight: 700,
          ),
          SizedBox(
            height: 64,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: _gallery.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (_, i) => i < _gallery.length - 1
                  ? _photo(_gallery[i])
                  : arLight
                  ? ClipRRect(
                      borderRadius: BorderRadius.circular(16),
                      child: Stack(
                        alignment: Alignment.center,
                        children: [
                          _photo(_gallery.last),
                          const Positioned.fill(
                            child: ColoredBox(color: Color(0x8C111827)),
                          ),
                          overflowCount,
                        ],
                      ),
                    )
                  : Container(
                      width: 64,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: p.text,
                        borderRadius: BorderRadius.circular(16),
                      ),
                      child: overflowCount,
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

class _ReviewCard extends StatelessWidget {
  const _ReviewCard({required this.review});
  final _SampleReview review;
  @override
  Widget build(BuildContext context) {
    final p = BloomColors.of(context);
    final reply = review.reply;
    final name = reply
        ? bbCopy(context, 'سارة ع.', 'Sara A.')
        : bbCopy(context, 'أحمد م.', 'Ahmad M.');
    final body = reply
        ? bbCopy(
            context,
            'النكهة رائعة والكمية مناسبة، بتمنى تضيفوا خيارات أكثر للصوص.',
            "Great flavor and good portion, wish you'd add more sauce options.",
          )
        : bbCopy(
            context,
            'الرامن لذيذ جداً، وصل سخن والتغليف ممتاز. أكيد رح أطلب مرة ثانية.',
            'The ramen was delicious, arrived hot and the packaging was great. Will definitely order again.',
          );
    final meal = reply
        ? bbCopy(context, 'رامن ميسو الحار', 'Spicy Miso Ramen')
        : bbCopy(context, 'رامن الدجاج المشوي', 'Grilled Chicken Ramen');
    return Container(
      constraints: BoxConstraints(minHeight: reply ? 218 : 228),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        border: Border.all(color: _edge(context)),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 10,
        children: [
          Row(
            spacing: 10,
            children: [
              Container(
                width: 40,
                height: 40,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: reply ? _greenWash(context) : p.wash,
                ),
                child: _text(
                  context,
                  name[0],
                  color: reply ? _green(context) : p.brandText,
                  weight: 700,
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 2,
                  children: [
                    Wrap(
                      spacing: 6,
                      children: [
                        _text(context, name, weight: 700),
                        _pill(
                          context,
                          bbCopy(context, 'طلب موثّق', 'Verified order'),
                          paint: _greenWash(context),
                          ink: _green(context),
                          icon: 'verifiedSmall',
                          height: 18,
                        ),
                      ],
                    ),
                    Row(
                      spacing: 6,
                      children: [
                        _stars(context, count: review.stars, small: true),
                        _text(
                          context,
                          reply
                              ? bbCopy(context, 'منذ 3 أيام', '3 days ago')
                              : bbCopy(context, 'منذ يومين', '2 days ago'),
                          color: p.muted,
                          size: 12,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
          ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 40),
            child: _text(context, body, color: p.secondary),
          ),
          if (review.photos)
            Row(
              spacing: 8,
              children: [
                for (final file in [
                  'kitchen-mohammad.jpg',
                  'kitchen-souad.jpg',
                ])
                  _photo(file, radius: 12),
              ],
            )
          else
            Container(
              padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 12),
              decoration: BoxDecoration(
                color: _surface(context),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 2,
                children: [
                  Row(
                    spacing: 6,
                    children: [
                      _glyph(context, 'store', 14),
                      _text(
                        context,
                        bbCopy(context, 'رد المطعم', 'Restaurant reply'),
                        color: p.brandText,
                        size: 12,
                        weight: 700,
                      ),
                    ],
                  ),
                  _text(
                    context,
                    bbCopy(
                      context,
                      'شكراً سارة! رح نضيف صوصات جديدة الأسبوع الجاي.',
                      "Thanks Sara! We're adding new sauces next week.",
                    ),
                    color: p.secondary,
                    size: 12,
                  ),
                ],
              ),
            ),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            spacing: 4,
            children: [
              Flexible(
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    vertical: 3,
                    horizontal: 10,
                  ),
                  decoration: BoxDecoration(
                    color: _surface(context),
                    borderRadius: BorderRadius.circular(99),
                  ),
                  child: Text.rich(
                    TextSpan(
                      text: bbCopy(context, 'الوجبة: ', 'Meal: '),
                      children: [
                        TextSpan(
                          text: meal,
                          style: bbText(12, p.secondary, weight: 700),
                        ),
                      ],
                    ),
                    style: bbText(12, p.muted, line: 16),
                  ),
                ),
              ),
              Row(
                spacing: 4,
                children: [
                  _glyph(context, 'thumb', 14),
                  _text(
                    context,
                    '${bbCopy(context, 'مفيد', 'Helpful')} (${review.helpful})',
                    color: p.muted,
                    size: 12,
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
    );
  }
}

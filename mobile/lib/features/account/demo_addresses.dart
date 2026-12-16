import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';

enum DemoAddress {
  home('البيت', 'Home', 'ألف', 'A', '١', '1'),
  work('العمل', 'Work', 'باء', 'B', '٢', '2'),
  family('بيت الأهل', 'Family home', 'جيم', 'C', '٣', '3');

  const DemoAddress(
    this._ar,
    this._en,
    this._laneAr,
    this._laneEn,
    this._numberAr,
    this._numberEn,
  );

  final String _ar, _en, _laneAr, _laneEn, _numberAr, _numberEn;

  String title(BuildContext context) => bbCopy(context, _ar, _en);

  String shortLabel(BuildContext context) => bbCopy(
    context,
    '$_ar · شارع المثال $_laneAr',
    '$_en · Sample Lane $_laneEn',
  );

  String fullLabel(BuildContext context) => bbCopy(
    context,
    'حي المثال، شارع المثال $_laneAr، مبنى $_numberAr',
    'Example District, Sample Lane $_laneEn, Building $_numberEn',
  );
}

import 'package:material_ui/material_ui.dart';

import '../../design/bloom_design.dart';

String couponErrorLabel(BuildContext context, String code) => switch (code) {
  'invalid' => bbCopy(
    context,
    'رمز الكوبون غير صالح.',
    'This coupon code is not valid.',
  ),
  'minimum' => bbCopy(
    context,
    'الطلب لم يصل إلى الحد الأدنى المطلوب للكوبون.',
    'Your order is below the minimum spend for this coupon.',
  ),
  'currency' => bbCopy(
    context,
    'عملة الكوبون لا تطابق عملة طلبك.',
    'This coupon currency does not match your order.',
  ),
  'target' => bbCopy(
    context,
    'الكوبون لا يشمل المطعم أو الأصناف في سلتك.',
    'This coupon does not apply to the items or restaurant in your cart.',
  ),
  'time' => bbCopy(
    context,
    'انتهت صلاحية الكوبون أو لم يبدأ بعد.',
    'This coupon has expired or is not active yet.',
  ),
  'usage' => bbCopy(
    context,
    'تم الوصول إلى الحد الأقصى لاستخدام هذا الكوبون.',
    'This coupon has reached its usage limit.',
  ),
  'disabled' => bbCopy(
    context,
    'هذا الكوبون متوقف حاليًا.',
    'This coupon is currently unavailable.',
  ),
  _ => bbCopy(
    context,
    'تعذّر تطبيق هذا الكوبون.',
    'This coupon could not be applied.',
  ),
};

String formatOfferExpiry(BuildContext context, DateTime expiresAt) {
  final local = expiresAt.toLocal();
  final date =
      '${local.year}-${local.month.toString().padLeft(2, '0')}-${local.day.toString().padLeft(2, '0')}';
  return bbCopy(context, 'ينتهي في $date', 'Expires $date');
}

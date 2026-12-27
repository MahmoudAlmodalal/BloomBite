import { orderStatusLabel, paymentStatusLabel, type OrderStatus, type PaymentStatus } from "@/lib/live-orders";

const historyLabels: Record<string, [string, string]> = {
  merchandise_subtotal: ["Merchandise subtotal", "إجمالي المنتجات"],
  net_merchandise: ["Net merchandise", "صافي المنتجات"],
  subtotal_plus_fee: ["Subtotal and fee", "الإجمالي والرسوم"],
  merchant: ["Restaurant", "المطعم"], delivery_owner: ["Delivery operator", "جهة التوصيل"],
  shared: ["Shared", "مشترك"], fulfillment_mode: ["Delivery mode", "طريقة التوصيل"],
  driver: ["Driver", "السائق"], customer: ["Customer", "العميل"],
  restaurant: ["Restaurant", "المطعم"], platform: ["Platform", "المنصة"],
  system: ["System", "النظام"], electronic: ["Electronic payment", "دفع إلكتروني"],
  cash_on_delivery: ["Cash on delivery", "الدفع عند الاستلام"], apple_pay: ["Apple Pay", "Apple Pay"],
  capture: ["Capture", "تحصيل"], refund: ["Refund", "استرداد"],
  completed: ["Completed", "مكتمل"], pending: ["Pending", "قيد الانتظار"],
  failed: ["Failed", "تعذّر التنفيذ"], placed: ["Order placed", "تم تسجيل الطلب"],
  restaurant_owner: ["Restaurant owner", "مالك المطعم"],
  restaurant_manager: ["Restaurant manager", "مدير المطعم"],
  restaurant_kitchen: ["Kitchen", "المطبخ"],
  platform_operations: ["Operations", "فريق العمليات"],
  payment_confirmed: ["Payment confirmed", "تم تأكيد الدفع"],
  cash_selected: ["Cash selected", "تم اختيار الدفع نقدًا"],
  stage_preparing: ["Preparation started", "بدأ التحضير"],
  stage_ready: ["Ready for pickup", "جاهز للاستلام"],
  picked_up: ["Picked up", "تم الاستلام"],
  cancellation_requested: ["Cancellation requested", "طُلب الإلغاء"],
  delivery_reported: ["Delivery issue reported", "تم الإبلاغ عن مشكلة توصيل"],
  ops_cancelled: ["Cancelled by operations", "ألغاه فريق العمليات"],
  delivery_failed: ["Delivery failed", "تعذّر التوصيل"],
  delivery_retry: ["Delivery retry", "إعادة محاولة التوصيل"],
  created: ["Payment initiated", "بدأت محاولة الدفع"],
  lookup: ["Payment check", "التحقق من الدفع"],
  callback: ["Provider notification", "إشعار مزوّد الدفع"],
  mismatch: ["Mismatch", "النتيجة غير متطابقة"],
  timeout: ["Timed out", "انتهت المهلة"],
  paid: ["Paid", "مدفوع"],
  refunded: ["Refunded", "تم الاسترداد"],
  sale: ["Sale", "بيع"], adjustment: ["Adjustment", "تسوية"],
  not_delivered: ["Not delivered", "لم يتم التسليم"],
  missing_snapshot: ["Terms snapshot missing", "لقطة الشروط مفقودة"],
  no_approved_terms: ["No approved terms", "لا توجد شروط معتمدة"],
  payout_evidence_missing: ["Payout evidence missing", "إثبات التحويل مفقود"],
  clearance_missing: ["Clearance missing", "سجل التحقق مفقود"],
  disputed: ["Disputed", "متنازع عليه"],
  cash_unverified: ["Cash unverified", "لم يُتحقق من النقد"],
  provider_unverified: ["Provider unverified", "لم يُتحقق من الدفع الإلكتروني"],
  ledger_unposted: ["Not yet posted", "لم يُرحّل القيد"],
  needs_review: ["Needs provider review", "بحاجة لمراجعة المزوّد"],
  sale_order_mismatch: ["Sale/order mismatch", "عدم تطابق البيع مع الطلب"],
  unbalanced_entry: ["Unbalanced entry", "قيد غير متوازن"],
};

export function historyLabel(value: string, en: boolean): string {
  const locale = en ? "en" : "ar";
  const explicit = historyLabels[value]?.[en ? 0 : 1];
  if (explicit) return explicit;
  const order = orderStatusLabel(value as OrderStatus, locale);
  return order === value ? paymentStatusLabel(value as PaymentStatus, locale) : order;
}

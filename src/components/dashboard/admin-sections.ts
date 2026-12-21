import type { IconName } from "@/components/ui/icon";
import type { AdminSection } from "./api";

export type AdminSectionGroupKey = "operations" | "support" | "finance" | "platform_admin";

export type AdminSectionMeta = {
  groupKey: AdminSectionGroupKey;
  icon: IconName;
  labelEn: string;
  labelAr: string;
  descEn: string;
  descAr: string;
};

export const ADMIN_GROUP_LABELS: Record<AdminSectionGroupKey, { en: string; ar: string }> = {
  operations: { en: "Operations", ar: "العمليات" },
  support: { en: "Support & moderation", ar: "الدعم والإشراف" },
  finance: { en: "Finance & settlements", ar: "المالية والتسويات" },
  platform_admin: { en: "Platform administration", ar: "إدارة المنصة" },
};

export const ADMIN_GROUP_ORDER: readonly AdminSectionGroupKey[] = [
  "operations",
  "support",
  "finance",
  "platform_admin",
];

export const ADMIN_SECTION_META: Record<string, AdminSectionMeta> = {
  restaurants: {
    groupKey: "operations",
    icon: "Home",
    labelEn: "Restaurants",
    labelAr: "المطاعم",
    descEn: "Review onboarding applications, approvals, and publication status.",
    descAr: "مراجعة طلبات انضمام المطاعم والموافقات وحالة النشر.",
  },
  orders: {
    groupKey: "operations",
    icon: "Bag",
    labelEn: "Orders",
    labelAr: "الطلبات",
    descEn: "Monitor active and completed orders with timelines.",
    descAr: "متابعة الطلبات الحالية والمكتملة وسجلها الزمني.",
  },
  drivers: {
    groupKey: "operations",
    icon: "User",
    labelEn: "Drivers",
    labelAr: "السائقون",
    descEn: "Manage driver roster, approvals, and availability.",
    descAr: "إدارة قائمة السائقين والاعتمادات وحالة التوفر.",
  },
  dispatch: {
    groupKey: "operations",
    icon: "MapPin",
    labelEn: "Dispatch",
    labelAr: "إدارة التوصيل",
    descEn: "Coordinate platform delivery assignments and coverage.",
    descAr: "تنسيق مهام التوصيل التابعة للمنصة ونطاق التغطية.",
  },
  promotions: {
    groupKey: "operations",
    icon: "Discount",
    labelEn: "Promotions",
    labelAr: "العروض",
    descEn: "Review campaign proposals, approvals, and active offers.",
    descAr: "مراجعة الحملات الترويجية والموافقات والعروض النشطة.",
  },
  banners: {
    groupKey: "operations",
    icon: "Star",
    labelEn: "Banners",
    labelAr: "اللافتات",
    descEn: "Configure discovery banners and featured placements.",
    descAr: "إدارة لافتات الاستكشاف والمواضع المميزة.",
  },
  payments: {
    groupKey: "operations",
    icon: "CreditCard",
    labelEn: "Payments",
    labelAr: "المدفوعات",
    descEn: "Reconcile payment attempts and gateway statuses.",
    descAr: "مطابقة محاولات الدفع وحالات البوابة.",
  },
  customers: {
    groupKey: "support",
    icon: "Search",
    labelEn: "Customer lookup",
    labelAr: "الدعم",
    descEn: "Look up verified customer accounts with masked contact details.",
    descAr: "البحث عن حسابات العملاء الموثقة مع إخفاء بيانات الاتصال.",
  },
  cases: {
    groupKey: "support",
    icon: "Mail",
    labelEn: "Support cases",
    labelAr: "طلبات الدعم",
    descEn: "Triage, respond to, and resolve customer and order cases.",
    descAr: "فرز ومعالجة وإغلاق تذاكر العملاء والطلبات.",
  },
  review_reports: {
    groupKey: "support",
    icon: "Alert",
    labelEn: "Review reports",
    labelAr: "بلاغات التقييمات",
    descEn: "Moderate flagged customer reviews and photos.",
    descAr: "مراجعة التقييمات والصور المبلّغ عنها.",
  },
  support_refunds: {
    groupKey: "support",
    icon: "Send",
    labelEn: "Request a refund",
    labelAr: "طلب استرداد",
    descEn: "Submit documented refund requests for finance review.",
    descAr: "تقديم طلبات استرداد موثّقة لمراجعة المالية.",
  },
  adjustments: {
    groupKey: "finance",
    icon: "Edit",
    labelEn: "Adjustments",
    labelAr: "التعديلات",
    descEn: "Create and review ledger balance adjustments.",
    descAr: "إنشاء ومراجعة تعديلات أرصدة دفتر الحسابات.",
  },
  terms: {
    groupKey: "finance",
    icon: "Paper",
    labelEn: "Settlement terms",
    labelAr: "شروط التسوية",
    descEn: "Configure commissions and settlement approval terms.",
    descAr: "ضبط العمولات وشروط اعتماد التسويات.",
  },
  ledger: {
    groupKey: "finance",
    icon: "CheckSquare",
    labelEn: "Ledger",
    labelAr: "دفتر الحسابات",
    descEn: "Inspect double-entry balances and financial records.",
    descAr: "عرض القيود المالية وأرصدة دفتر الحسابات.",
  },
  finance_history: {
    groupKey: "finance",
    icon: "Clock",
    labelEn: "Finance history",
    labelAr: "السجل المالي",
    descEn: "Browse historical finance and reconciliation events.",
    descAr: "تصفح السجل التاريخي للعمليات والمطابقات المالية.",
  },
  refunds: {
    groupKey: "finance",
    icon: "CreditCard",
    labelEn: "Refunds",
    labelAr: "استرداد المدفوعات",
    descEn: "Process and track payment refund operations.",
    descAr: "معالجة ومتابعة عمليات استرداد المدفوعات.",
  },
  cash_reimbursements: {
    groupKey: "finance",
    icon: "Check",
    labelEn: "Cash reimbursements",
    labelAr: "المبالغ النقدية المستردة",
    descEn: "Record and verify cash-on-delivery reimbursements.",
    descAr: "تسجيل وتوثيق المبالغ النقدية المستردة.",
  },
  finance_refunds: {
    groupKey: "finance",
    icon: "CircleCheck",
    labelEn: "Review refund requests",
    labelAr: "مراجعة طلبات الاسترداد",
    descEn: "Approve or decline support-submitted refund requests.",
    descAr: "اعتماد أو رفض طلبات الاسترداد المرسلة من الدعم.",
  },
  handovers: {
    groupKey: "finance",
    icon: "Bag",
    labelEn: "Cash handovers",
    labelAr: "تسليم النقد",
    descEn: "Verify driver cash collections and shift handovers.",
    descAr: "التحقق من تحصيلات السائقين النقدية وتسليم الورديات.",
  },
  provider: {
    groupKey: "finance",
    icon: "Filter",
    labelEn: "Provider reconciliation",
    labelAr: "مطابقة المزوّد",
    descEn: "Match gateway settlement reports against platform records.",
    descAr: "مطابقة تقارير مزوّد الدفع مع سجلات المنصة.",
  },
  batches: {
    groupKey: "finance",
    icon: "Paper",
    labelEn: "Settlement batches",
    labelAr: "دفعات التسوية",
    descEn: "Prepare, submit, and review merchant settlement batches.",
    descAr: "إعداد وإرسال ومراجعة دفعات تسوية المطاعم.",
  },
  payouts: {
    groupKey: "finance",
    icon: "CreditCard",
    labelEn: "Payouts",
    labelAr: "التحويلات",
    descEn: "Record and reconcile executed merchant payouts.",
    descAr: "تسجيل ومطابقة التحويلات المنفّذة للمطاعم.",
  },
  staff: {
    groupKey: "platform_admin",
    icon: "Lock",
    labelEn: "Staff",
    labelAr: "الموظفون",
    descEn: "Manage platform staff grants, permissions, and suspensions.",
    descAr: "إدارة صلاحيات موظفي المنصة والتعليقات.",
  },
  audit: {
    groupKey: "platform_admin",
    icon: "Eye",
    labelEn: "Audit history",
    labelAr: "سجل التدقيق",
    descEn: "Inspect operator actions and immutable audit logs.",
    descAr: "الاطلاع على إجراءات المشغّلين وسجل التدقيق.",
  },
  performance: {
    groupKey: "platform_admin",
    icon: "Star",
    labelEn: "Performance reports",
    labelAr: "تقارير الأداء",
    descEn: "Review platform financial and operational performance.",
    descAr: "مراجعة تقارير الأداء المالي والتشغيلي للمنصة.",
  },
};

export function getAdminSectionMeta(section: AdminSection): AdminSectionMeta {
  return (
    ADMIN_SECTION_META[section.key] ?? {
      groupKey: "platform_admin",
      icon: "Settings",
      labelEn: section.key.replace(/_/g, " "),
      labelAr: section.key.replace(/_/g, " "),
      descEn: "Open this authorized platform tool.",
      descAr: "افتح أداة المنصة المصرّح بها.",
    }
  );
}

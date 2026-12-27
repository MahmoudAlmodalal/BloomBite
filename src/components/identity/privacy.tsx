type Props = { en: boolean; supportEmail?: string };

export function SupportEmail({ en, supportEmail }: Props) {
  if (!supportEmail) return null;
  return <p>
    {en ? "For order or privacy questions, email support at " :
      "للاستفسار عن طلبك أو خصوصيتك، راسل الدعم عبر "}
    <a href={"mailto:" + supportEmail}><bdi dir="ltr">{supportEmail}</bdi></a>
  </p>;
}

export function Privacy({ en }: Pick<Props, "en">) {
  return <details>
    <summary>{en ? "Privacy and data retention" : "الخصوصية والاحتفاظ بالبيانات"}</summary>
    <p>{en
      ? "We use your account details, photo and preferences to manage your profile, your delivery address and instructions to deliver orders, and access and audit records to protect your account."
      : "نستخدم بيانات الحساب والصورة والتفضيلات لإدارة ملفك، وعنوان التوصيل والتعليمات لتوصيل طلباتك، وسجلات الوصول والتدقيق لحماية حسابك."}</p>
    <p>{en
      ? "Location and browser notifications are optional. You can enter an address manually, read updates in your inbox and change permissions in your browser settings."
      : "الوصول إلى موقعك وإشعارات المتصفح اختياريان. يمكنك إدخال العنوان يدويًا وقراءة التحديثات في صندوق الوارد وتغيير الأذونات في إعدادات المتصفح."}</p>
    <p>{en
      ? "To request closure, sign in and open Account. Closing your account signs you out on every device. There is no automatic deletion schedule. After review, we may remove your name, phone, photo, preferences and saved addresses. Your email stays reserved. Order details including delivery destinations, support history, financial records and audit logs remain on file."
      : "لطلب الإغلاق، سجّل الدخول وافتح «حسابي». يُنهي الإغلاق جلساتك على كل الأجهزة. لا يوجد جدول حذف تلقائي. بعد المراجعة، قد نحذف اسمك وهاتفك وصورتك وتفضيلاتك وعناوينك المحفوظة. يبقى بريدك محجوزًا ونحتفظ بتفاصيل الطلبات بما فيها مواقع التوصيل وسجل الدعم والسجلات المالية وسجلات التدقيق."}</p>
  </details>;
}

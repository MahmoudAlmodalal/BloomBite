import { Suspense } from "react";
import { LiveOrderDetail } from "./live-order-detail";

type Props = {
  params: Promise<{ id: string }>;
  locale: "ar" | "en";
  theme: "light" | "dark";
};

async function Order({ params, locale, theme }: Props) {
  const { id } = await params;
  return <LiveOrderDetail orderId={id} locale={locale} theme={theme} />;
}

export function OrderDetailPage(props: Props) {
  const message = props.locale === "en" ? "Loading order…" : "جارٍ تحميل الطلب…";
  return (
    <Suspense fallback={<p role="status">{message}</p>}>
      <Order {...props} />
    </Suspense>
  );
}

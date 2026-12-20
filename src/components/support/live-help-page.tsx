import { Suspense } from "react";
import type { SupportLocale } from "@/lib/live-support";
import { LiveHelpScreen } from "./live-help-screen";

type Query = Promise<{
  order?: string | string[];
  case?: string | string[];
}>;

type Props = {
  searchParams: Query;
  locale: SupportLocale;
  theme: "light" | "dark";
};

function singleParam(value: string | string[] | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

async function HelpContent({ searchParams, locale, theme }: Props) {
  const params = await searchParams;
  const orderId = singleParam(params.order);
  const caseReference = singleParam(params.case);
  return (
    <LiveHelpScreen
      locale={locale}
      theme={theme}
      initialOrderId={orderId}
      initialCaseReference={caseReference}
    />
  );
}

export function LiveHelpPage(props: Props) {
  const message = props.locale === "en" ? "Loading help…" : "جارٍ تحميل المساعدة…";
  return (
    <Suspense fallback={<p role="status">{message}</p>}>
      <HelpContent {...props} />
    </Suspense>
  );
}

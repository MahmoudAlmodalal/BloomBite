import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Simulator } from "./simulator";

export const metadata: Metadata = {
  title: "BloomBite",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function SimulatorPage(props: PageProps<"/payments/simulator/[attemptId]">) {
  return (
    <Suspense fallback={<main aria-busy="true" />}>
      <Attempt {...props} />
    </Suspense>
  );
}

async function Attempt({
  params,
  searchParams,
}: PageProps<"/payments/simulator/[attemptId]">) {
  const { attemptId } = await params;
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(attemptId)) notFound();
  const { lang, theme } = await searchParams;
  return (
    <Simulator key={attemptId} attemptId={attemptId}
      lang={lang === "ar" ? "ar" : "en"} theme={theme === "dark" ? "dark" : "light"} />
  );
}

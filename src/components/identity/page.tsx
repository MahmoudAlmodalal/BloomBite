import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import Identity from "./identity-client";

async function IdentityWithContact() {
  await connection();
  const email = process.env.BB_SUPPORT_EMAIL?.trim() ?? "";
  // Only a public mailbox is accepted. Exclude mailto parameters and encoded headers.
  const valid = email.length <= 254 && /^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(email);
  return <Identity supportEmail={valid ? email : undefined} />;
}

export default function IdentityPage({ children }: { children?: ReactNode }) {
  return <Suspense>
    {children ? <Identity>{children}</Identity> : <IdentityWithContact />}
  </Suspense>;
}

import type { Metadata } from "next";
import Link from "next/link";
import { DarkArDiscoveryGlyph } from "@/components/status/dark-ar-discovery-glyph";
import { StatusScreen } from "@/components/status/status-screen";
import styles from "@/components/status/status.module.css";

export const metadata: Metadata = { title: "BloomBite | لا يوجد اتصال بالإنترنت" };
export default function Page() {
  return <StatusScreen theme="dark" variant="offline" visual={<DarkArDiscoveryGlyph name="offline" />}
    heading={"لا يوجد اتصال بالإنترنت"} description={"تأكد من اتصالك بالواي فاي أو بيانات الجوال وحاول مرة ثانية."}
    footer={<Link className={styles.bottomAction} href="/ar/dark">إعادة المحاولة</Link>} />;
}

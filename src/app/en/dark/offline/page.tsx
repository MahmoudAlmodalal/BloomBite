import type { Metadata } from "next";
import Link from "next/link";
import { DiscoveryGlyph } from "@/components/status/discovery-glyph";
import { StatusScreen } from "@/components/status/status-screen";
import styles from "@/components/status/status.module.css";

export const metadata: Metadata = { title: "BloomBite | No internet connection" };
export default function Offline() {
  return <StatusScreen locale="en" theme="dark" variant="offline" visual={<DiscoveryGlyph name="offline" />}
    heading="No internet connection" description="Check your Wi-Fi or mobile data and try again."
    footer={<Link className={styles.bottomAction} href="/en/dark">Try again</Link>} />;
}

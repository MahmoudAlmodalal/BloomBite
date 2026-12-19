import { SessionBoundary } from "@/components/identity/session-boundary";
import { DestinationProvider } from "@/components/delivery/destination";
import type { Metadata } from "next";
import { Almarai, Baloo_Bhaijaan_2, Cairo, Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const baloo = Baloo_Bhaijaan_2({ subsets: ["arabic", "latin"], variable: "--font-baloo" });
const cairo = Cairo({ subsets: ["arabic"], variable: "--font-cairo" });
const almarai = Almarai({
  subsets: ["arabic"],
  weight: ["300", "400", "700", "800"],
  variable: "--font-app-almarai",
});

export const metadata: Metadata = { title: "BloomBite" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ar"
      className={`${inter.variable} ${cairo.variable} ${almarai.variable} ${baloo.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <SessionBoundary />
        <DestinationProvider>{children}</DestinationProvider>
      </body>
    </html>
  );
}

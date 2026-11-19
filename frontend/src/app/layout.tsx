import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const vazirmatn = localFont({
  src: "./fonts/Vazirmatn-Variable.woff2",
  variable: "--font-vazirmatn",
  weight: "100 900",
  style: "normal",
  display: "swap",
  preload: true,
  fallback: ["Tahoma", "Arial", "sans-serif"],
});

export const metadata: Metadata = {
  title: "آزاد گذر | بازار تخصصی خودروهای منطقه آزاد و واردات موقت",
  description: "خرید، فروش و خدمات تخصصی خودروهای دارای پلاک منطقه آزاد و واردات موقت. معرفی نمایندگی‌ها و نمایشگاه‌های معتبر خودرو.",
  icons: {
    icon: "/images/brand/azadgozar-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <body className={`${vazirmatn.variable} ${vazirmatn.className} antialiased bg-background text-foreground`}>
        {children}
        <Toaster />
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Glowleaf · Creator Partnerships", template: "%s · Glowleaf" },
  description: "AI-assisted creator outreach and negotiation for Glowleaf Skincare, within approved limits.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#050806", colorScheme: "dark" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} h-full`}>
      <body className="min-h-full">
        {children}
        <Toaster theme="dark" position="bottom-right" toastOptions={{ style: { background: "#101712", border: "1px solid rgba(255,255,255,0.1)", color: "#F5F8F2" } }} />
      </body>
    </html>
  );
}

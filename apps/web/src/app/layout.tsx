import type { Metadata } from "next";
import { ShopProvider } from "@/components/shop-context";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "AVA OTP — OTP, Bulk Calling & AI Chatbot API Platform",
    template: "%s | AVA OTP",
  },
  description:
    "Send OTP by email, SMS and voice, run bulk calling campaigns, and deploy AI chatbots — all with one developer account and transparent credit packages.",
  applicationName: "AVA OTP",
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%230f766e'/%3E%3Ctext x='50%25' y='58%25' dominant-baseline='middle' text-anchor='middle' font-family='Arial' font-weight='900' font-size='28' fill='white'%3EAV%3C/text%3E%3C/svg%3E",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-aurora-light min-h-screen">
        <ShopProvider>{children}</ShopProvider>
      </body>
    </html>
  );
}

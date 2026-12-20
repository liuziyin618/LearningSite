import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "学习时光 · 家庭学习积分站",
  description: "记录学习、复习单词，把每一点努力兑换成编程时光。",
  icons: { icon: "/favicon.svg" }
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1765e9" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="zh-CN"><body suppressHydrationWarning>{children}</body></html>;
}

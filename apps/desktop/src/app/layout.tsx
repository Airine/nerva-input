import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Best Input",
  description: "Best Input desktop companion"
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}

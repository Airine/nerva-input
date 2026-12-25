import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Nerva Input",
  description: "Nerva Input desktop companion"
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

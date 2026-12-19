import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KARGO — KNIGHT Ecosystem Gateway",
  description: "Unified sign-in and ecosystem routing for KNIGHT Warehouse & Store portals",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased bg-[#09090b] text-zinc-100">
        {children}
      </body>
    </html>
  );
}

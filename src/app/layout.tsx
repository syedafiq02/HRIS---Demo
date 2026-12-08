import type { Metadata, Viewport } from "next";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "TTR PeopleHub", template: "%s · TTR PeopleHub" },
  description: "TTraders Resources — Empowering People. Simplifying Work.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#142b45" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-MY" className="h-full antialiased">
      <body className="min-h-full">
        {children}
        <Toaster position="top-right" richColors closeButton />
      </body>
    </html>
  );
}

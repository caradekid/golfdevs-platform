import './globals.css';
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";
import { LocaleProvider } from "@/lib/i18n/client";
import { getT } from "@/lib/i18n/server";

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

export const metadata = { title: 'golfdevs' };

export const viewport = { viewportFit: 'cover' };

export default async function Layout({ children }: { children: React.ReactNode }) {
  const { locale } = await getT();
  return (
    <html lang={locale} className={cn("font-sans", geist.variable)}>
      <body><LocaleProvider locale={locale}>{children}</LocaleProvider></body>
    </html>
  );
}

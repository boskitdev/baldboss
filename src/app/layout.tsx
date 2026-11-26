import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { Toaster } from "sonner";
import "./globals.css";
import { SiteHeader } from "@/common/components/layout/site-header";
export const metadata: Metadata = { title: "BaldBoss", description: "Get roasted before you get funded." };
export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
 return <html lang="en"><body><ClerkProvider><SiteHeader/>{children}<Toaster theme="dark" /></ClerkProvider></body></html>;
}

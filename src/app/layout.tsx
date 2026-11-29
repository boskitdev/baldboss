import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { Toaster } from "sonner";
import "@touchcastllc/napster-companion-api/styles";
import "./globals.css";
export const metadata: Metadata = { title: "BaldBoss", description: "Get roasted before you get funded." };
export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) {
 return <html lang="en"><body><ClerkProvider>{children}<Toaster theme="dark" /></ClerkProvider></body></html>;
}

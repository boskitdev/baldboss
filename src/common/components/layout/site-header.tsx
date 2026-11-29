"use client";
import Link from "next/link";
import { Gavel } from "lucide-react";
import { useAuth, UserButton } from "@clerk/nextjs";
export function SiteHeader(){
 const {isLoaded,isSignedIn}=useAuth();
 return <header className="border-b border-zinc-800"><div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-8"><Link href="/" className="flex items-center gap-2 text-lg sm:text-xl font-black tracking-tight"><Gavel className="text-yellow-400" aria-hidden="true"/><span>BALD<span className="text-yellow-400">BOSS.</span></span></Link><nav aria-label="Main navigation" className="flex flex-wrap justify-end items-center gap-x-3 gap-y-1 text-xs sm:text-sm sm:gap-4 font-semibold"><Link href="/boardroom" className="text-zinc-200 hover:text-yellow-400">The Boardroom</Link>{isLoaded && (isSignedIn?<><Link href="/dashboard" className="text-yellow-400">My Office</Link><UserButton/></>:<Link href="/sign-in" className="text-yellow-400">Sign in</Link>)}</nav></div></header>;
}

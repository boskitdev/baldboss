"use client";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { UserButton } from "@clerk/nextjs";
export function AdminHeader(){return <header className="border-b border-zinc-800 bg-zinc-950"><div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-4 px-6"><Link href="/admin" className="flex items-center gap-2 text-lg font-bold"><ShieldCheck className="text-yellow-400" aria-hidden="true"/>BaldBoss HQ</Link><nav aria-label="Admin account" className="flex items-center gap-4 text-sm"><Link href="/" className="text-zinc-300 hover:text-white">View site</Link><UserButton/></nav></div></header>;}

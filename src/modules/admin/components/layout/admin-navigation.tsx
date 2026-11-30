"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";
const entries=[["/admin","Overview"],["/admin/studio/criteria","Criteria Library"],["/admin/studio/rubrics","Rubric Builder"],["/admin/studio/bosses","Boss Registry"],["/admin/operations/users","Users"],["/admin/operations/sessions","Sessions"],["/admin/operations/evaluations","Evaluations"],["/admin/operations/usage","Usage & Budget"],["/admin/operations/settings","Settings"],["/admin/operations/audit","Audit Logs"]] as const;
export function AdminNavigationLinks({pathname}:{pathname:string}) {
 const current=pathname.replace(/\/+$/,"");
 return <nav aria-label="Admin navigation" className="flex flex-wrap gap-2 md:flex-col">{entries.map(([href,label])=>{
  const active=current===href||(href!=="/admin"&&current.startsWith(href+"/"));
  return <Link key={href} href={href} aria-current={active?"page":undefined} className={"rounded-md border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400 "+(active?"border-yellow-400/50 bg-yellow-400/15 text-yellow-300 font-semibold":"border-transparent bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white")}>{label}</Link>;
 })}</nav>;
}
export function AdminNavigation(){return <AdminNavigationLinks pathname={usePathname()??""}/>;}

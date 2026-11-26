import {notFound} from "next/navigation";
import {sharedReport} from "@/modules/reports/access.server";
import {PdfControls} from "@/modules/reports/components/pdf-controls";
import {ReportView} from "@/modules/reports/components/report-view";
export const dynamic="force-dynamic";
export const metadata={title:"Shared evaluation — BaldBoss",robots:{index:false,follow:false,nocache:true}};
export default async function Shared({params}:{params:Promise<{token:string}>}){const {token}=await params,r=await sharedReport(token);if(!r)notFound();return <main className="mx-auto max-w-4xl space-y-5 p-6"><h1 className="text-3xl font-bold">Shared evaluation</h1><p>Read-only report. Private meeting transcript excluded.</p><ReportView report={r}/><PdfControls href={"/api/share/"+token+"/pdf"}/></main>;}

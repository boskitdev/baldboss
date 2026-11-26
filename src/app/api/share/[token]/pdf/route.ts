import {sharedReport} from "@/modules/reports/access.server";
import {renderReportPdf} from "@/modules/reports/pdf.server";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(_:Request,{params}:{params:Promise<{token:string}>}){const {token}=await params,r=await sharedReport(token);if(!r)return new Response(null,{status:404,headers:{"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow"}});const pdf=await renderReportPdf(r);return new Response(new Uint8Array(pdf),{headers:{"Content-Type":"application/pdf","Content-Disposition":"attachment; filename=baldboss-evaluation.pdf","Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"}});}

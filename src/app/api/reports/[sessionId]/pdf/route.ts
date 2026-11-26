import {requireUser} from "@/common/server/auth";
import {ownerReport} from "@/modules/reports/access.server";
import {renderReportPdf} from "@/modules/reports/pdf.server";
import {z} from "zod";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(_:Request,{params}:{params:Promise<{sessionId:string}>}){const u=await requireUser(),{sessionId}=await params;if(!z.uuid().safeParse(sessionId).success)return new Response(null,{status:404});const r=await ownerReport(u.id,sessionId);if(!r)return new Response(null,{status:404});const pdf=await renderReportPdf(r.projection);return new Response(new Uint8Array(pdf),{headers:{"Content-Type":"application/pdf","Content-Disposition":"attachment; filename=baldboss-evaluation.pdf","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});}

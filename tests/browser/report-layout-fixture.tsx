import {createRoot} from "react-dom/client";
import {useState} from "react";
import {ReportView} from "@/modules/reports/components/report-view";
import {ShareControls} from "@/modules/reports/components/share-controls";
import {PdfControls} from "@/modules/reports/components/pdf-controls";
import {MeetingDetailFrame,MeetingOverviewGrid,TranscriptFilters} from "@/modules/sessions/components/meeting-detail-layout";
import {SiteShell} from "@/common/components/layout/site-shell";
import type {ReportProjection} from "@/modules/reports/projection";
const rationale="The target customer is identified as first-time founders. The market demand and specific buyer context require more evidence. ".repeat(6)+"x".repeat(200);
const report:ReportProjection={sessionTitle:"A".repeat(100),bossName:"Fixture Boss",rubricName:"Fixture rubric",status:"partial",original:{summary:rationale,fields:{customer:rationale}},revised:null,initial:{score:40,officialScore:null,provisional:true,coverageBps:5500},final:null,delta:null,comparableCoverageBps:0,verdict:null,criteria:[{name:"Problem & Target Customer",weightBps:3000,initial:{score:40,status:"scored",rationale},final:null,delta:null}],contributions:[],research:[{claim:"Fixture research",summary:rationale,sourceUrl:"https://example.org/"+"a".repeat(200),sourceTitle:null,verificationStatus:"unverified"}],priorities:[],methodology:"Fixture only"};
function App(){const [tab,setTab]=useState("report");return <SiteShell><div onClick={e=>{const a=(e.target as HTMLElement).closest("a");if(a?.getAttribute("href")?.startsWith("?tab=")){e.preventDefault();setTab(a.getAttribute("href")!.slice(5));}}}><MeetingDetailFrame title={report.sessionTitle!} subtitle="Fixture Boss · Completed" tab={tab}>{tab==="overview"?<MeetingOverviewGrid entries={[["Status","Completed"],["Provider billable time","200s (legacy accounting)"],["Long value",rationale]]}/>:tab==="transcript"?<><TranscriptFilters stageName={()=>"Long configured stage name with many words"}/><article className="min-w-0 [overflow-wrap:anywhere]">{rationale}</article></>:<><ReportView report={report}/><PdfControls href="/fixture.pdf"/><ShareControls session="fixture" shares={[]}/></>}</MeetingDetailFrame></div></SiteShell>}
createRoot(document.getElementById("root")!).render(<App/>);

import {createRoot} from "react-dom/client";
import {ReportView} from "@/modules/reports/components/report-view";
import {ShareControls} from "@/modules/reports/components/share-controls";
import type {ReportProjection} from "@/modules/reports/projection";
const rationale="The target customer is identified as first-time founders. The market demand and specific buyer context require more evidence. ".repeat(6);
const report:ReportProjection={sessionTitle:null,bossName:"Fixture Boss",rubricName:"Fixture rubric",status:"partial",original:null,revised:null,initial:{score:40,officialScore:null,provisional:true,coverageBps:5500},final:null,delta:null,comparableCoverageBps:0,verdict:null,criteria:[{name:"Problem & Target Customer",weightBps:3000,initial:{score:40,status:"scored",rationale},final:null,delta:null}],contributions:[],research:[],priorities:[],methodology:"Fixture only"};
function App(){return <main className="mx-auto max-w-5xl space-y-4 p-6"><ReportView report={report}/><ShareControls session="fixture" shares={[]}/></main>}
createRoot(document.getElementById("root")!).render(<App/>);

import type {HistoryTurn} from "@/integrations/napster/contracts";
export type VoiceDraftDecision={source:"provider_observed"|"agent_interpreted";utterance:string;providerItemId?:string};
// Limited, reversible plan changes only. This is not an identity or financial authorization classifier.
export function clearDraftDecision(text:string,decision:"accepted"|"rejected"){
 const t=text.trim().toLowerCase().replace(/[’]/g,"'");
 if(!t||t.length>500||/[?]|\b(maybe|perhaps|not sure|unsure|might|could|if|what if|i think|consider|not yet|later)\b/.test(t))return false;
 const no=/\b(no|reject|disagree|don't|do not|not agree|leave it|skip it|rather not)\b/.test(t);
 const yes=/\b(yes|accept|agree|go ahead|let's do (?:it|that)|do (?:it|that)|sounds good|add (?:it|that)|that works|that makes sense)\b/.test(t);
 return decision==="accepted"?yes&&!no:no&&!yes;
}
const normalize=(t:string)=>t.trim().toLowerCase().replace(/[’]/g,"'").replace(/[^\p{L}\p{N}]+/gu," ").trim();
export function draftDecisionEvidence(text:string,decision:"accepted"|"rejected",createdAt:number,turns:HistoryTurn[]|undefined,now=Date.now()):VoiceDraftDecision|null{
 if(!clearDraftDecision(text,decision))return null;
 const recent=(turns??[]).filter(t=>t.role==="user"&&!t.interrupted&&t.timestamp*1000>=createdAt&&t.timestamp*1000>=now-45000&&t.timestamp*1000<=now+2000);
 const latest=recent.at(-1);
 if(latest){if(normalize(latest.text)!==normalize(text))return null;return {source:"provider_observed",utterance:latest.text,...(latest.providerItemId?{providerItemId:latest.providerItemId}:{})};}
 return {source:"agent_interpreted",utterance:text};
}

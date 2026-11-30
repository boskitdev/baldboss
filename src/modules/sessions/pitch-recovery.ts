import {proposalSchema} from "@/modules/evaluation/engine";
import {isSubstantivePitch,isNonProposalDialogue,isAbsenceOfProposal,isAmbiguousPitch} from "./voice-orchestration";
export function isPitchRecoveryTurn(text:string){return isSubstantivePitch(text);}
export function hasProposalContent(value:{summary:string;fields:Record<string,string>}){return (!isAbsenceOfProposal(value.summary)&&value.summary.split(/\n+/).some(isPitchRecoveryTurn))||Object.values(value.fields).some(v=>!!v.trim()&&!isNonProposalDialogue(v)&&!isAbsenceOfProposal(v)&&!isAmbiguousPitch(v));}
type Turn={role:string;text:string;timestamp:number};
type Observation={text:string;receivedAt:number};
export type PitchRecovery={proposal:{summary:string;fields:Record<string,string>};source:"provider_pitch_observations"|"saved_candidate"|"owner_browser_observations"|"initial_brief";privateCapture:boolean;turnCount:number};
export function recoverPitch(input:{candidate?:unknown;brief?:string|null;providerTurns?:Turn[];browserTurns?:Observation[];start:number;cutoff:number}):PitchRecovery|null{
 if(!Number.isFinite(input.start)||!Number.isFinite(input.cutoff)||input.start>input.cutoff)return null;
 const build=(texts:string[],source:PitchRecovery["source"]):PitchRecovery|null=>{if(!texts.some(isSubstantivePitch))return null;const unique=[...new Set(texts.map(t=>t.trim()).filter(isPitchRecoveryTurn))].slice(-12).map(t=>t.slice(0,1000));if(!unique.length)return null;const proposal=proposalSchema.safeParse({summary:unique.join("\n").slice(0,12000),fields:{}});return proposal.success?{proposal:proposal.data,source,privateCapture:true,turnCount:unique.length}:null;};
 const provider=(input.providerTurns??[]).filter(t=>t.role==="user"&&Number.isFinite(t.timestamp)&&t.timestamp*1000>=input.start&&t.timestamp*1000+(Number.isInteger(t.timestamp)?1000:1)<=input.cutoff);const authoritative=build(provider.map(t=>t.text),"provider_pitch_observations");
 const browser=(input.browserTurns??[]).filter(t=>Number.isFinite(t.receivedAt)&&t.receivedAt>=input.start&&t.receivedAt<=input.cutoff);const browserTexts=browser.map(t=>t.text);const late=browser.filter(t=>t.receivedAt>Math.max(0,...provider.map(p=>p.timestamp*1000))&&!provider.some(p=>p.text.trim()===t.text.trim()));
 if(authoritative){if(late.some(t=>isPitchRecoveryTurn(t.text)))return build([...provider.map(t=>t.text),...late.map(t=>t.text)],"owner_browser_observations")??authoritative;return authoritative;}
 const browserRecovery=build(browserTexts,"owner_browser_observations");
 if(browserRecovery)return browserRecovery;
 const saved=proposalSchema.safeParse(input.candidate);if(saved.success&&hasProposalContent(saved.data))return {proposal:saved.data,source:"saved_candidate",privateCapture:false,turnCount:0};
 const brief=proposalSchema.safeParse({summary:input.brief??"",fields:{}});return brief.success&&hasProposalContent(brief.data)?{proposal:brief.data,source:"initial_brief",privateCapture:false,turnCount:0}:null;
}
export function pitchRecoveryBounds(s:{contextState:unknown;stageDeadlineAt:Date|null},closedAt=Infinity){const c=s.contextState as {readyConfirmedAt?:string;pitchCaptureBoundaryAt?:string;pitchCaptureDeadlineAt?:string};const start=Date.parse(c.readyConfirmedAt??""),boundary=Date.parse(c.pitchCaptureBoundaryAt??"")||s.stageDeadlineAt?.getTime()||NaN;const cutoff=Math.min(closedAt,Date.parse(c.pitchCaptureDeadlineAt??"")||boundary);return {start,cutoff};}

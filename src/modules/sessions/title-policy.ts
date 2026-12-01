import {isSubstantivePitch,isNonProposalDialogue} from "./voice-orchestration";
// A semantic title remains the native agent's judgment, constrained by actual user data.
export function titleEligible(v:{title:string;brief?:string|null;turns:string[];existing?:string|null;revision?:{count:number;lastUserAt:number};latestUserAt:number}){const meaningful=(t:string)=>isSubstantivePitch(t)&&t.trim().length>=12&&!/^(?:xin chào|chào bạn|chào sếp|hello|good morning|good afternoon|how are you)(?:[.!\s]+)?$/iu.test(t.trim());if(!semanticTitle(v.title)||isNonProposalDialogue(v.title)||!((v.brief&&meaningful(v.brief))||v.turns.some(meaningful)))return false;if(v.existing&&(!v.revision||v.revision.count>=2||v.latestUserAt<=v.revision.lastUserAt))return false;return true;}

/** A generated title is a label, not a dialogue turn. */
export function semanticTitle(input:string|undefined|null){const t=input?.trim();if(!t||t.length<3||t.length>100||/[\r\n\x00-\x1f]/.test(t)||t.split(/\s+/).length>12||/^(?:hello|hi|hey|xin chào|chào|so |well |i(?:'m| am| have| want| think)|we(?:'re| are| have| want)|my |our |tôi |mình |em |tao |chúng tôi )\b/iu.test(t)||/[.!?]$/.test(t))return null;return t;}
/** Never expose a raw transcript as title. */
export function proposalTitleExcerpt(summary:string|null|undefined){return (summary??"").split(/\n+/).some(t=>t.trim().length>=12&&isSubstantivePitch(t))?"Idea evaluation":null;}

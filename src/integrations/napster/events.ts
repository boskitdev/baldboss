import { z } from "zod";
// A recognized transcript must never be rejected because optional provider
// correlation metadata is absent, null, or uses an unfamiliar representation.
const correlation=z.object({item_id:z.unknown().optional(),talk_id:z.unknown().optional(),previous_item_id:z.unknown().optional(),response_id:z.unknown().optional(),content_index:z.unknown().optional(),sentence_index:z.unknown().optional(),sequence:z.unknown().optional(),timestamp:z.unknown().optional()});
const eventSchema=z.object({event:z.string().max(120),data:correlation.extend({state:z.unknown().optional(),reason:z.unknown().optional(),message:z.unknown().optional()}).nullish()});
const messageSchema=correlation.extend({action:z.unknown().optional(),role:z.unknown().optional(),content:z.unknown().optional()});
const identity=(x:unknown)=>typeof x==="string"&&x.length>0&&x.length<=200?x:undefined;
const index=(x:unknown)=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0?x:undefined;
const time=(x:unknown)=>typeof x==="number"&&Number.isFinite(x)?x:typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T/.test(x)&&Number.isFinite(Date.parse(x))?Date.parse(x):undefined;
export type VoiceEvent =
 | {type:"connection";state:"ready"|"failed"}
 | {type:"speech";speaker:"user"|"boss";state:"started"|"ended"|"canceled"|"preparing";providerItemId?:string;providerTalkId?:string;sentenceIndex?:number;reason?:string;observation?:"getter";proactive?:boolean}
 | {type:"transcript";speaker:"user"|"boss";state:"partial"|"completed";text:string;providerItemId?:string;providerTalkId?:string;contentIndex?:number;previousItemId?:string;responseId?:string;providerSequence?:number;providerTimestamp?:number;proactive?:boolean};
export function normalizeVoiceEvent(raw:unknown):VoiceEvent|null{
 const p=eventSchema.safeParse(raw);if(!p.success)return null;
 const {event,data}=p.data;
 if(event==="avatar_state_changed"&&(data?.state==="ready"||data?.state==="failed"))return {type:"connection",state:data.state};
 if(event==="speech_started"||event==="speech_ended"||event==="speech_stopped")return {type:"speech",speaker:"user",state:event==="speech_started"?"started":"ended",providerItemId:identity(data?.item_id)};
 if(event==="talk_state_changed"&&(data?.state==="started"||data?.state==="ended"||data?.state==="canceled"||data?.state==="preparing"||data?.state==="in_progress"))return {type:"speech",speaker:"boss",state:data.state==="in_progress"?"started":data.state,providerItemId:identity(data.talk_id),providerTalkId:identity(data.talk_id),sentenceIndex:index(data.sentence_index),reason:typeof data.reason==="string"?data.reason.slice(0,120):undefined};
 const parsed=messageSchema.safeParse(data?.message);const m=parsed.success?parsed.data:undefined;
 // Both SDK MessageAction values are browser observations. Neither is authoritative REST history.
 if(event==="message_received"&&(m?.action==="delta"||m?.action==="completed")&&(m.role==="assistant"||m.role==="user")&&typeof m.content==="string")return {type:"transcript",speaker:m.role==="assistant"?"boss":"user",state:m.action==="completed"?"completed":"partial",text:m.content.slice(0,16000),providerItemId:identity(data?.item_id)??identity(m.item_id),providerTalkId:identity(data?.talk_id)??identity(m.talk_id),contentIndex:index(data?.content_index)??index(m.content_index),previousItemId:identity(data?.previous_item_id)??identity(m.previous_item_id),responseId:identity(data?.response_id)??identity(m.response_id),providerSequence:index(data?.sequence)??index(m.sequence),providerTimestamp:time(data?.timestamp)??time(m.timestamp)};
 return null;
}
export function createScopedEventSink(connectionId:string,emit:(event:VoiceEvent)=>void){
 let active=true;
 return {accept(sourceId:string,raw:unknown){if(!active||sourceId!==connectionId)return;const e=normalizeVoiceEvent(raw);if(e)emit(e);},close(){active=false;}};
}
export function normalizeFinalHistory(items:{role:"agent"|"user";text:string;timestamp:number}[]){
 return items.map((i,index)=>({speaker:i.role==="agent"?"boss" as const:"user" as const,state:"final" as const,text:i.text,providerTimestamp:i.timestamp,historyIndex:index}));
}
export type MicControl={readonly isMicMuted:boolean;muteMic():void;unmuteMic():void};
export async function withTemporaryMicMute<T>(mic:MicControl,work:()=>Promise<T>,stillCurrent:()=>boolean=()=>true){
 const original=mic.isMicMuted;mic.muteMic();
 try{return await work();}finally{if(stillCurrent()){if(original)mic.muteMic();else mic.unmuteMic();}}
}

// Redacted browser diagnostics: never retain text, audio, token, IDs, or arbitrary payload values.
export function voiceEnvelopeKind(raw:unknown){
 const obj=raw&&typeof raw==="object"&&!Array.isArray(raw)?raw as Record<string,unknown>:null;
 const data=obj?.data&&typeof obj.data==="object"?obj.data as Record<string,unknown>:null;
 const m=data?.message&&typeof data.message==="object"?data.message as Record<string,unknown>:null;
 const safe=(v:unknown)=>typeof v==="string"&&/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(v)?v:"unknown";
 const event=safe(obj?.event),role=["user","assistant","agent","system"].includes(String(m?.role))?String(m?.role):"unknown",action=["delta","completed","started","ended","canceled"].includes(String(m?.action))?String(m?.action):"unknown";
 const tool=typeof m?.tool==="string"&&["get_session_state","get_evaluation_rubric","update_context","record_evidence","request_stage_transition","request_stage_extension","submit_assessment","propose_change","resolve_change","finalize_review","focus_review_panel","set_session_title"].includes(m.tool)?m.tool:null;
 return event+(tool?":"+tool:"")+":"+role+":"+action+":"+(typeof m?.content==="string"?"text":"no-text")+":"+(normalizeVoiceEvent(raw)?"recognized":"unrecognized");
}

export function voiceMetadataKind(raw:unknown){const x=raw&&typeof raw==="object"?raw as Record<string,unknown>:null,d=x?.data&&typeof x.data==="object"?x.data as Record<string,unknown>:null;if(!d||!["speech_started","speech_ended","speech_stopped","talk_state_changed","message_received"].includes(String(x?.event)))return null;const kind=x?.event==="message_received"?"message":x?.event==="talk_state_changed"?"talk":"user_speech";const fields=["item_id","talk_id","content_index","sentence_index","previous_item_id","response_id","sequence","timestamp","audio_start_ms","audio_end_ms"].map(k=>d[k]!==undefined&&d[k]!==null?"1":"0").join("");const state=["started","ended","canceled","preparing","in_progress"].includes(String(d.state))?String(d.state):"other";const reason=["interrupted","turn_detected","canceled","cancelled"].includes(String(d.reason))?String(d.reason):"other";const m=d.message&&typeof d.message==="object"?d.message as Record<string,unknown>:{};const nested=["item_id","talk_id","content_index","sentence_index","previous_item_id","response_id","sequence","timestamp","audio_start_ms","audio_end_ms"].map(k=>m[k]!==undefined&&m[k]!==null?"1":"0").join("");return "metadata:"+kind+":"+fields+":"+nested+":"+state+":"+reason;}

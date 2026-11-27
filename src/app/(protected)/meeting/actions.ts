"use server";
import {assertStagingRequest} from "@/modules/sessions/execution-request.server";
import {stagingDeployment} from "@/modules/sessions/execution-policy";
import {requireUser} from "@/common/server/auth";
import {reserveControlledSession} from "@/modules/sessions/admission.server";
import {prepareControlledConnection,issueControlledConnection,confirmControlledReady,endControlledSession,recoverClosedHistory} from "@/modules/sessions/connection.server";
import {resolveUserChange,freezePitch,freezeRevision,extendPitch} from "@/modules/sessions/lifecycle.server";
import {z} from "zod";
import {after} from "next/server";
import {reconcileSchedulerOperations} from "@/integrations/scheduler/accounting.server";
export async function startControlledMeeting(input:unknown){const u=await requireUser();try{await assertStagingRequest();const started=Date.now();const s=await reserveControlledSession(u.id,input);console.info("BALDBOSS_STARTUP_TIMING",JSON.stringify({sessionId:s.id,step:"admission",ms:Date.now()-started}));await prepareControlledConnection(u.id,s.id);return {id:s.id};}catch{return {error:"Controlled live admission unavailable. No connection has been opened."};}}
export async function obtainMeetingGrant(id:string){const u=await requireUser();await assertStagingRequest();return issueControlledConnection(u.id,z.uuid().parse(id));}
export async function confirmMeeting(id:string,connectionId:string,readiness:{avatarReady:boolean;mediaReady:boolean;contextReady:boolean;sdkInitialized:boolean;micUnmuted:boolean;outputUnmuted:boolean}){z.object({avatarReady:z.literal(true),mediaReady:z.literal(true),contextReady:z.literal(true),sdkInitialized:z.literal(true),micUnmuted:z.literal(true),outputUnmuted:z.literal(true)}).strict().parse(readiness);const u=await requireUser();await assertStagingRequest();await confirmControlledReady(u.id,z.uuid().parse(id),z.string().regex(/^[A-Za-z0-9_-]{1,200}$/).parse(connectionId));}
export async function endMeeting(id:string){const u=await requireUser();try{const result=await endControlledSession(z.uuid().parse(id),"user_requested",u.id);if(stagingDeployment())after(async()=>{if(result.resolved)try{await recoverClosedHistory(u.id,z.uuid().parse(id));}catch{console.warn("Deferred final history recovery unavailable");}try{await reconcileSchedulerOperations();}catch{console.warn("Deferred scheduler reconciliation unavailable");}});return result;}catch{return {resolved:false};}}
export async function decideContribution(id:string,version:number,key:string,contribution:string,decision:"accepted"|"rejected"){const u=await requireUser();await assertStagingRequest();await resolveUserChange(u.id,z.uuid().parse(id),version,key,contribution,decision);}

export async function submitPitch(id:string,version:number,key:string,summary:string,fields:unknown){const u=await requireUser();await assertStagingRequest();await freezePitch(u.id,z.uuid().parse(id),version,key,{summary,fields});}
export async function submitRevision(id:string,version:number,key:string){const u=await requireUser();await assertStagingRequest();await freezeRevision(u.id,z.uuid().parse(id),version,key);}
export async function requestPitchExtension(id:string,version:number,key:string){const u=await requireUser();await assertStagingRequest();await extendPitch(u.id,z.uuid().parse(id),version,key);}

export async function recoverMeetingHistory(id:string){const u=await requireUser();await assertStagingRequest();return recoverClosedHistory(u.id,z.uuid().parse(id));}

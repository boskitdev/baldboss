"use server";
import {requireUser} from "@/common/server/auth";
import {reserveControlledSession} from "@/modules/sessions/admission.server";
import {issueControlledConnection,confirmControlledReady,endControlledSession} from "@/modules/sessions/connection.server";
import {resolveUserChange} from "@/modules/sessions/lifecycle.server";
import {z} from "zod";
export async function startControlledMeeting(input:unknown){const u=await requireUser();try{const s=await reserveControlledSession(u.id,input);return {id:s.id};}catch{return {error:"Controlled live admission unavailable. No connection has been opened."};}}
export async function obtainMeetingGrant(id:string){const u=await requireUser();return issueControlledConnection(u.id,z.uuid().parse(id));}
export async function confirmMeeting(id:string){const u=await requireUser();await confirmControlledReady(u.id,z.uuid().parse(id));}
export async function endMeeting(id:string){const u=await requireUser();try{await endControlledSession(z.uuid().parse(id),"user_requested",u.id);return {resolved:true};}catch{return {resolved:false};}}
export async function decideContribution(id:string,version:number,key:string,contribution:string,decision:"accepted"|"rejected"){const u=await requireUser();await resolveUserChange(u.id,z.uuid().parse(id),version,key,contribution,decision);}

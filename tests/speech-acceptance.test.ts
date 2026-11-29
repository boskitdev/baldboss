import {expect,it} from "vitest";
import {normalizeVoiceEvent} from "@/integrations/napster/events";
import {accumulateCaption,activeBossCaption,visibleConversation,type Caption} from "@/modules/sessions/captions";
import {effectiveDuration,protectedSpeechDeadline} from "@/modules/sessions/duration-policy";
import {compactMeetingPolicy,adjacentWarningSpeech} from "@/modules/sessions/compact-policy";
import {activeReservation} from "@/modules/sessions/controlled-policy";
import {defaultEndingPolicy} from "@/config/ending-policy";
function replay(raw:unknown[],at=1000){return raw.reduce<Caption[]>((rows,r,i)=>{const e=normalizeVoiceEvent(r);return e?accumulateCaption(rows,e,"test",at+i*100):rows;},[]);}
const user={event:"speech_started"},boss={event:"talk_state_changed",data:{state:"started",talk_id:"b-talk"}},text=(role:string,item_id:string,content:string)=>({event:"message_received",data:{item_id,message:{role,action:"completed",content}}});
it("replays ID-less user speech and delayed user text across distinct assistant talk and item IDs",()=>{const raw=[user,boss,text("assistant","b-item","Reply")];let rows=replay(raw);expect(visibleConversation(rows,1300).map(x=>x.text)).toEqual([""]);rows=accumulateCaption(rows,normalizeVoiceEvent(text("user","u-item","Pitch"))!,"test",1600);expect(rows.map(x=>x.text)).toEqual(["Pitch","Reply"]);expect(rows[1].providerTalkId).toBe("b-talk");expect(rows[1].providerItemId).toBe("b-item");expect(accumulateCaption(rows,normalizeVoiceEvent(text("user","u-item","Pitch"))!,"test",1700)).toEqual(rows);});
it("does not confuse generation completion with speech completion or show stale subtitle",()=>{let rows=replay([boss,text("assistant","b-item","One two three four five six seven eight nine ten eleven twelve thirteen fourteen")]);expect(activeBossCaption(rows,true,1500)?.text).not.toContain("fourteen");expect(adjacentWarningSpeech(rows,900)).toBe(false);rows=accumulateCaption(rows,normalizeVoiceEvent({event:"talk_state_changed",data:{talk_id:"b-talk",state:"ended"}})!,"test",1800);expect(activeBossCaption(rows,true,1800)).toBeUndefined();expect(adjacentWarningSpeech(rows,900)).toBe(true);rows=accumulateCaption(rows,normalizeVoiceEvent({event:"talk_state_changed",data:{talk_id:"next",state:"started"}})!,"test",1900);expect(activeBossCaption(rows,true,1900)).toBeUndefined();});
it("does not attach late text to an unrelated expired placeholder",()=>{const rows=replay([user,boss,text("assistant","b-item","Reply")]);const late=accumulateCaption(rows,normalizeVoiceEvent(text("user","late","New thought"))!,"test",20000);expect(late.at(-1)?.text).toBe("New thought");});
it("allocates conversational grace within pre-authorized hard reserve",()=>{const d=effectiveDuration({...compactMeetingPolicy,endingPolicy:defaultEndingPolicy},activeReservation("evaluation"));expect(d.conversationalGraceSeconds).toBe(6);expect(d.protectedWithGraceSeconds).toBe(223);expect(protectedSpeechDeadline(0,45,6,225000,172)).toBe(51000);expect(protectedSpeechDeadline(0,45,6,225000,180)).toBe(45000);});

import {createSpeechCoordinator} from "@/modules/sessions/speech-coordinator";
it("serializes response commands, waits for active turns, never infers playback from generated text",()=>{
 const s=createSpeechCoordinator(),idle={muted:false,audioMuted:false,userTalking:false,bossTalking:false};
 expect(s.activity(0)).toBe("unknown");s.sample(idle,1000);expect(s.canTrigger(1200)).toBe(false);expect(s.canTrigger(2100)).toBe(true);expect(s.beginCommand(2100)).toBe(true);expect(s.beginCommand(2200)).toBe(false);
 s.observe({type:"transcript",speaker:"boss",state:"completed",text:"generated"},2300);expect(s.activity(2300)).toBe("preparing");
 s.observe({type:"speech",speaker:"boss",state:"started",providerTalkId:"a"},2500);s.sample({...idle,bossTalking:true},2600);expect(s.canTrigger(9000)).toBe(false);
 s.sample({...idle,bossTalking:true,userTalking:true},9100);expect(s.activity(9100)).toBe("both");expect(s.canTrigger(9100)).toBe(false);
 s.observe({type:"speech",speaker:"boss",state:"ended",providerTalkId:"a"},9200);s.sample(idle,9300);expect(s.canTrigger(9500)).toBe(false);expect(s.canTrigger(10300)).toBe(true);s.close();expect(s.canTrigger(11000)).toBe(false);
});

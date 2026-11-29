import {describe,it,expect} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {accumulateCaption,activeBossCaption,visibleConversation,type Caption} from "@/modules/sessions/captions";
import {normalizeVoiceEvent,voiceMetadataKind,voiceEnvelopeKind} from "@/integrations/napster/events";
import {createOpeningOperation} from "@/modules/sessions/voice-orchestration";
import {createReadinessConfirmation} from "@/modules/sessions/readiness";
import {ConversationPanel} from "@/modules/sessions/components/meeting-workspace";
import {createOrderedDiagnostic} from "@/modules/sessions/ordered-diagnostic";
const msg=(role:string,content:string,action="completed",meta={})=>({event:"message_received",data:{message:{role,content,action,...meta}}});
const talk=(state:string,talk_id:string)=>({event:"talk_state_changed",data:{state,talk_id}});
describe("latest owner greeting and setup recovery",()=>{
 it("holds the reply until missing user-start greeting recognition arrives; preserves proactive opening",()=>{
 let r:Caption[]=[];let n=0;const add=(raw:unknown,proactive=false)=>{const e=normalizeVoiceEvent(raw)!;r=accumulateCaption(r,proactive&&e.type!=="connection"?{...e,proactive}:e,"g",++n*500);};
 add(talk("preparing","opening"),true);r=accumulateCaption(r,{type:"speech",speaker:"boss",state:"started",observation:"getter",proactive:true},"g",++n*500);add(msg("assistant","Ready when you are"),true);add(talk("started","opening"),true);add(talk("ended","opening"),true);
 add(talk("preparing","reply"));add(msg("assistant","Hey there", "delta"));add(talk("started","reply"));add(msg("assistant","Hey there, let’s dive in"));
 expect(visibleConversation(r,5000).map(x=>x.text)).toEqual(["Ready when you are"]);
 add(msg("user","Hi, boss."));
 expect(visibleConversation(r,6000).map(x=>x.text)).toEqual(["Ready when you are","Hi, boss.","Hey there, let’s dive in"]);
 const html=renderToStaticMarkup(<ConversationPanel captions={r} now={6000} bossName="Nico"/>);expect(html.indexOf("Hi, boss.")).toBeLessThan(html.indexOf("Hey there"));expect(r.filter(x=>x.speaker==="boss")).toHaveLength(2);
 });
 it("reads nested correlation fields without logging their values",()=>{const raw=msg("assistant","private","completed",{item_id:"i",previous_item_id:"u",content_index:2});expect(normalizeVoiceEvent(raw)).toMatchObject({providerItemId:"i",previousItemId:"u",contentIndex:2});expect(voiceMetadataKind(raw)).toContain("0000000000:1010100000");});
 it("does not drop recognized text when optional nested metadata has unexpected types",()=>{for(const meta of [{timestamp:"2026-11-29T06:55:01.130Z",item_id:"i",response_id:"r",content_index:0},{timestamp:"not-a-timestamp",item_id:"i",response_id:{id:"r"},content_index:"0"},{timestamp:{seconds:1},item_id:null,previous_item_id:7,content_index:-1}]){const raw=msg("assistant","Ready when you are","delta",meta);expect(normalizeVoiceEvent(raw)).toMatchObject({type:"transcript",speaker:"boss",text:"Ready when you are"});expect(voiceEnvelopeKind(raw)).toMatch(/:recognized$/);}});
 it("keeps user and Boss text with malformed optional fields",()=>{let rows:Caption[]=[];for(const raw of [msg("assistant","Opening","completed",{timestamp:"2026-11-29T06:55:01.130Z",item_id:"a"}),msg("user","Hi boss","completed",{timestamp:"bad",item_id:"u"}),msg("assistant","Reply","completed",{timestamp:null,item_id:"b",previous_item_id:"u"})]){const event=normalizeVoiceEvent(raw);expect(event).not.toBeNull();rows=accumulateCaption(rows,event!,"g",1000);}expect(visibleConversation(rows,2000).map(c=>c.text)).toEqual(["Opening","Hi boss","Reply"]);});
 it("paces from playback rather than generation and clears after interruption",()=>{let r=accumulateCaption([],normalizeVoiceEvent(talk("started","b"))!,"g",1000);r=accumulateCaption(r,normalizeVoiceEvent(msg("assistant","one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen"))!,"g",1100);expect(activeBossCaption(r,true,1100)?.text).toContain("one two");expect(activeBossCaption(r,true,4000)?.text).toContain("seven eight");r=accumulateCaption(r,normalizeVoiceEvent(talk("canceled","b"))!,"g",4500);expect(activeBossCaption(r,true,4600)).toBeUndefined();});
 it("confirms after real playback observation and quiet recovery without substantive pitch",async()=>{const states:string[]=[];const op=createOpeningOperation(x=>states.push(x));await op.request(async()=>{},()=>true);op.bossTranscript("Ready when you are");op.sample({bossTalking:true,userTalking:false},1000);op.sample({bossTalking:false,userTalking:false},2000);op.sample({bossTalking:false,userTalking:false},2800);expect(op.state()).toBe("completed");let commits=0;const confirmation=createReadinessConfirmation({deadline:()=>10000,now:()=>3000,confirm:async()=>{commits++},onState:()=>{}});await Promise.all([confirmation.run(),confirmation.run()]);expect(commits).toBe(1);});
 it("keeps bounded aliased trace without transcript or provider identity",()=>{const trace=createOrderedDiagnostic(0),e=normalizeVoiceEvent(msg("user","PRIVATE CANARY","completed",{item_id:"SECRET_ID"}))!;const r=accumulateCaption([],e,"g",10);trace.observe(e,[],r,null,10);expect(JSON.stringify(trace.snapshot())).not.toMatch(/PRIVATE CANARY|SECRET_ID/);expect(trace.snapshot()[0]).toMatchObject({n:1,item:"a1",operation:"created"});});
});

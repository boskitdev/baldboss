import {expect,it,vi} from "vitest";
import {createScopedEventSink,normalizeFinalHistory,normalizeVoiceEvent,withTemporaryMicMute} from "../../src/integrations/napster/events";
it("normalizes only documented events and excludes unknown finals",()=>{
 expect(normalizeVoiceEvent({event:"avatar_state_changed",data:{state:"ready"}})).toEqual({type:"connection",state:"ready"});
 expect(normalizeVoiceEvent({event:"speech_started"})).toMatchObject({type:"speech",speaker:"user",state:"started"});
 expect(normalizeVoiceEvent({event:"talk_state_changed",data:{state:"ended",talk_id:"a"}})).toMatchObject({type:"speech",speaker:"boss",state:"ended",providerItemId:"a"});
 expect(normalizeVoiceEvent({event:"message_received",data:{message:{role:"assistant",action:"delta",content:"hello"}}})).toMatchObject({type:"transcript",speaker:"boss",state:"partial",text:"hello"});
 expect(normalizeVoiceEvent({event:"message_received",data:{message:{role:"system",action:"delta",content:"private"}}})).toBeNull();
 expect(normalizeVoiceEvent({event:"message_received",data:{message:{role:"assistant",action:"done",content:"not verified"}}})).toBeNull();
 expect(normalizeFinalHistory([{role:"agent",text:"hello",timestamp:1}])[0]).toMatchObject({speaker:"boss",state:"final",providerTimestamp:1});
});
it("drops callbacks from stale connections",()=>{
 const emit=vi.fn(),sink=createScopedEventSink("a",emit),raw={event:"speech_started"};sink.accept("b",raw);sink.accept("a",raw);sink.close();sink.accept("a",raw);expect(emit).toHaveBeenCalledTimes(1);
});
it("restores previous mic state, including failures and stale generation",async()=>{
 let muted=false;const mic={get isMicMuted(){return muted;},muteMic(){muted=true;},unmuteMic(){muted=false;}};
 await withTemporaryMicMute(mic,async()=>{expect(muted).toBe(true);});expect(muted).toBe(false);
 muted=true;await expect(withTemporaryMicMute(mic,async()=>{throw Error("timeout");})).rejects.toThrow();expect(muted).toBe(true);
 muted=false;await withTemporaryMicMute(mic,async()=>{},()=>false);expect(muted).toBe(true);
});

it("normalizes the SDK completed action as a browser observation, not an authoritative history record",()=>{expect(normalizeVoiceEvent({event:"message_received",data:{item_id:"u",message:{role:"user",action:"completed",content:"hello"}}})).toEqual({type:"transcript",speaker:"user",state:"completed",text:"hello",providerItemId:"u"});expect(normalizeVoiceEvent({event:"message_received",data:{message:{action:"completed",content:"unattributed"}}})).toBeNull();});

import {describe,it,expect,vi} from "vitest";
import {createMeetingWakeLock} from "@/modules/sessions/meeting-wake-lock";
function sentinel(){let fn=()=>{};const lock={released:false,release:vi.fn(async()=>{lock.released=true;fn();}),addEventListener:(_:"release",cb:()=>void)=>{fn=cb;}};return lock;}
describe("meeting screen lifecycle",()=>{
 it("acquires once and releases when stopped",async()=>{const lock=sentinel(),request=vi.fn(async()=>lock),o=createMeetingWakeLock({request,visible:()=>true,verify:async()=>true,observe:()=>{}});await Promise.all([o.start(),o.start()]);expect(request).toHaveBeenCalledTimes(1);o.stop();expect(lock.release).toHaveBeenCalledTimes(1);});
 it("requires server validity on restoration after revocation",async()=>{let valid=false;const lock=sentinel(),request=vi.fn(async()=>lock),o=createMeetingWakeLock({request,visible:()=>true,verify:async()=>valid,observe:()=>{}});await o.start();await lock.release();await o.restore();expect(request).toHaveBeenCalledTimes(1);valid=true;await o.restore();expect(request).toHaveBeenCalledTimes(2);});
 it("releases a late acquisition after end",async()=>{const lock=sentinel();let resolve!:(v:typeof lock)=>void;const o=createMeetingWakeLock({request:()=>new Promise(r=>resolve=r),visible:()=>true,verify:async()=>true,observe:()=>{}});const start=o.start();o.stop();resolve(lock);await start;expect(lock.release).toHaveBeenCalledTimes(1);});
 it("does not fail when unsupported",async()=>{const observe=vi.fn();const o=createMeetingWakeLock({visible:()=>true,verify:async()=>true,observe});await o.start();expect(observe).toHaveBeenCalledWith("wake_unavailable");});
});

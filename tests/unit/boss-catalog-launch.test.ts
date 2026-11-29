import {expect,it} from "vitest";
import {readFileSync} from "node:fs";
it("keeps catalog cards mapped to exact registry room and uses no voice SDK",()=>{const s=readFileSync("src/modules/bosses/components/home-hero.tsx","utf8");expect(s).toContain('href={"/prepare/"+b.id}');expect(s).not.toContain("napster-companion-api");expect(s).toContain('href="/boardroom"');expect(s).not.toContain('href="#choose-boss"');});
it("keeps public live provider safety gate closed",async()=>{const {napsterCapabilities}=await import("../../src/integrations/napster/capabilities");expect(napsterCapabilities.publicLiveReady).toBe(false);});

import {readFileSync} from "node:fs";import {expect,it} from "vitest";
const read=(p:string)=>readFileSync(p,"utf8");
it("keeps one sticky footer in the ordinary shell, not the Home hero",()=>{expect(read("src/common/components/layout/site-shell.tsx")).toContain("min-h-dvh");expect(read("src/common/components/layout/site-shell.tsx")).toContain("<SiteFooter/>");expect(read("src/modules/bosses/components/home-hero.tsx")).not.toContain("<footer");});
it("keeps route loader accessible and reduced motion aware",()=>{const s=read("src/common/components/layout/page-loader.tsx");expect(s).toContain('role="status"');expect(s).toContain("motion-reduce:animate-none");});
it("keeps one preparation controller and the full-width guarded start",()=>{const s=read("src/modules/sessions/components/preparation-form.tsx");expect(s.match(/<VoiceCheck/g)).toHaveLength(1);expect(s).toContain("h-12 w-full");expect(s).toContain("disabled={!controlled||!consent||starting||busy}");expect(s).toContain("Before you start");});

it("uses the shared header on the live meeting route without adding a footer behind the fixed controls",()=>{const s=read("src/app/(protected)/meeting/layout.tsx");expect(s).toContain("<SiteHeader/>");expect(s).not.toContain("<SiteFooter");});

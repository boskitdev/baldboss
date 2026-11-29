import {SiteHeader} from "@/common/components/layout/site-header";
// The live workspace owns its fixed bottom controls; do not add the ordinary site footer.
export default function MeetingLayout({children}:{children:React.ReactNode}){return <div className="min-h-dvh"><SiteHeader/>{children}</div>;}

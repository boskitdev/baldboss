import {SiteHeader} from "./site-header";
import {SiteFooter} from "./site-footer";
export function SiteShell({children}:{children:React.ReactNode}){return <div data-site-shell className="flex min-h-dvh flex-col"><SiteHeader/><div data-site-content className="flex flex-1 flex-col">{children}</div><SiteFooter/></div>;}

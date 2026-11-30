import {AdminHeader} from "./admin-header";
import {AdminNavigation} from "./admin-navigation";
export function AdminShell({children}:{children:React.ReactNode}){return <div className="min-h-dvh"><AdminHeader/><div className="mx-auto grid max-w-7xl gap-6 px-6 py-6 md:grid-cols-[200px_minmax(0,1fr)]"><aside><AdminNavigation/></aside><main className="min-w-0">{children}</main></div></div>;}

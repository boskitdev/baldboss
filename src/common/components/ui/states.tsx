import { Skeleton } from "./skeleton";
export function LoadingState({label="Loading…"}:{label?:string}){return <div role="status" className="space-y-3"><p>{label}</p><Skeleton className="h-8 w-full"/><Skeleton className="h-8 w-2/3"/></div>;}
export function EmptyState({title,description}:{title:string;description?:string}){return <div className="rounded-lg border border-dashed border-zinc-700 p-6"><h2 className="font-semibold">{title}</h2>{description&&<p className="mt-2 text-zinc-400">{description}</p>}</div>;}
export function ErrorState({message="Something went wrong.",children}:{message?:string;children?:React.ReactNode}){return <div role="alert" className="rounded-lg border border-zinc-700 p-6"><p>{message}</p>{children}</div>;}

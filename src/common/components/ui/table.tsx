import type { ComponentPropsWithRef } from "react";
import { cn } from "@/common/utils/cn";
export function Table({className,...props}:ComponentPropsWithRef<"table">){return <div className="overflow-x-auto"><table {...props} className={cn("w-full text-left text-sm",className)}/></div>}
export function TableHeader({className,...props}:ComponentPropsWithRef<"thead">){return <thead {...props} className={cn("border-b border-zinc-700",className)}/>;}
export function TableBody({className,...props}:ComponentPropsWithRef<"tbody">){return <tbody {...props} className={cn("divide-y divide-zinc-800",className)}/>;}
export function TableRow({className,...props}:ComponentPropsWithRef<"tr">){return <tr {...props} className={cn("align-top",className)}/>;}
export function TableHead({className,...props}:ComponentPropsWithRef<"th">){return <th {...props} className={cn("px-3 py-2 font-semibold",className)}/>;}
export function TableCell({className,...props}:ComponentPropsWithRef<"td">){return <td {...props} className={cn("px-3 py-2",className)}/>;}
export function TableCaption({className,...props}:ComponentPropsWithRef<"caption">){return <caption {...props} className={cn("py-2 text-zinc-400",className)}/>;}

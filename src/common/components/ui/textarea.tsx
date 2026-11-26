import type { ComponentPropsWithRef } from "react";
import { cn } from "@/common/utils/cn";
export function Textarea({className,...props}:ComponentPropsWithRef<"textarea">){return <textarea {...props} className={cn("min-h-24 w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 focus-visible:outline-2 focus-visible:outline-yellow-400",className)}/>;}

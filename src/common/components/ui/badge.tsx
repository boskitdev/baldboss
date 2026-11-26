import type { ComponentPropsWithRef } from "react";
import { cn } from "@/common/utils/cn";
export function Badge({className,...props}:ComponentPropsWithRef<"span">){return <span {...props} className={cn("inline-flex rounded-full border border-zinc-700 px-2 py-0.5 text-xs font-medium",className)}/>;}

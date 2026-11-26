import type { ComponentPropsWithRef } from "react";
import { cn } from "@/common/utils/cn";
export function Skeleton({className,...props}:ComponentPropsWithRef<"div">){return <div {...props} aria-hidden="true" className={cn("animate-pulse rounded bg-zinc-800 motion-reduce:animate-none",className)}/>;}

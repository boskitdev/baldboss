import type { ComponentPropsWithRef } from "react";
import { cn } from "@/common/utils/cn";
export type InputProps = ComponentPropsWithRef<"input">;
export function Input({className,...props}:InputProps){return <input {...props} className={cn("w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 focus-visible:outline-2 focus-visible:outline-yellow-400",className)}/>;}

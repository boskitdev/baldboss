import type { ComponentPropsWithRef } from "react";
import { cn } from "@/common/utils/cn";
export function Button({className,type="button",...props}:ComponentPropsWithRef<"button">){return <button {...props} type={type} className={cn("rounded-md bg-yellow-400 px-4 py-2 font-semibold text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow-400 disabled:cursor-not-allowed disabled:opacity-50",className)}/>;}

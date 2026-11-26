"use client";
import { Input,type InputProps } from "@/common/components/ui/input";
export function SearchInput({value,onValueChange,...props}:Omit<InputProps,"type"|"value"|"onChange">&{value:string;onValueChange:(value:string)=>void}){
 return <div className="flex items-center gap-2"><Input aria-label="Search" {...props} type="search" value={value} onChange={e=>onValueChange(e.target.value)}/>{value&&<button type="button" aria-label="Clear search" className="rounded border border-zinc-700 px-3 py-2 text-sm" onClick={()=>onValueChange("")}>Clear</button>}</div>;
}

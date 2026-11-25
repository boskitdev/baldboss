"use client";
import { Input,type InputProps } from "@/common/components/ui/input";
import { slugify } from "@/common/utils/slug";
export type SlugInputProps = Omit<InputProps,"onChange"|"type"|"value"> & {value:string;onValueChange:(value:string)=>void};
export function SlugInput({value,onValueChange,...props}:SlugInputProps){return <Input {...props} type="text" value={value} onChange={event=>onValueChange(slugify(event.target.value))} autoCapitalize="none" spellCheck={false}/>;}

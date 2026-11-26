export function isDuplicateSlug(error:unknown):boolean{
 const seen=new Set<unknown>();let current=error;
 while(current&&typeof current==="object"&&!seen.has(current)){
  seen.add(current);const e=current as {code?:string;constraint?:string;cause?:unknown};
  if(e.code==="23505"&&typeof e.constraint==="string"&&/^(bosses|criteria|rubrics)_slug_unique$/.test(e.constraint))return true;
  current=e.cause;
 }
 return false;
}
export function formError(error:unknown){return isDuplicateSlug(error)?{field:"slug",message:"This slug is already in use."}:{field:null,message:"The operation could not be completed."};}

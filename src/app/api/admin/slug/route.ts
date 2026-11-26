import { auth } from "@clerk/nextjs/server";
import { AccountUnavailableError } from "@/modules/users/provision.server";
import { requireUser } from "@/common/server/auth";
import { slugAvailabilitySchema } from "@/common/validation/slug.schema";
import { isSlugAvailable } from "@/common/server/slug.server";
export async function GET(request:Request){
 const headers={"Cache-Control":"no-store"};
 if(!(await auth()).userId)return Response.json({error:"Authentication required"},{status:401,headers});
 try{if((await requireUser()).role!=="admin")return Response.json({error:"Forbidden"},{status:403,headers});}
 catch(error){return Response.json({error:error instanceof AccountUnavailableError?"Account unavailable":"Service unavailable"},{status:error instanceof AccountUnavailableError?403:503,headers});}
 const q=new URL(request.url).searchParams;
 const parsed=slugAvailabilitySchema.safeParse({namespace:q.get("namespace"),slug:q.get("slug"),excludeId:q.get("excludeId")??undefined});
 if(!parsed.success)return Response.json({error:"Invalid slug or namespace"},{status:400,headers});
 try{const {namespace,slug,excludeId}=parsed.data;return Response.json({available:await isSlugAvailable(namespace,slug,excludeId)},{headers});}
 catch{return Response.json({error:"Availability unavailable"},{status:503,headers});}
}

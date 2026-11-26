import { requireAdmin } from "@/common/server/auth";
import { slugAvailabilitySchema } from "@/common/validation/slug.schema";
import { isSlugAvailable } from "@/common/server/slug.server";
export async function GET(request:Request){
 await requireAdmin();
 const q=new URL(request.url).searchParams;
 const parsed=slugAvailabilitySchema.safeParse({namespace:q.get("namespace"),slug:q.get("slug"),excludeId:q.get("excludeId")??undefined});
 const headers={"Cache-Control":"no-store"};
 if(!parsed.success)return Response.json({error:"Invalid slug or namespace"},{status:400,headers});
 try{const {namespace,slug,excludeId}=parsed.data;return Response.json({available:await isSlugAvailable(namespace,slug,excludeId)},{headers});}
 catch{return Response.json({error:"Availability unavailable"},{status:503,headers});}
}

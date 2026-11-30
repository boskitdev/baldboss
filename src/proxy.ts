import { clerkMiddleware } from "@clerk/nextjs/server";
export default clerkMiddleware(async (auth,request)=>{if(/^\/prepare\/[0-9a-f-]{36}\/?$/i.test(request.nextUrl.pathname)){const session=await auth();if(!session.userId)return session.redirectToSignIn({returnBackUrl:request.url});}});
export const config = { matcher: ["/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)", "/(api|trpc)(.*)"] };

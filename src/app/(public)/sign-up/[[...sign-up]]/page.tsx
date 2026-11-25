import { SignUp } from "@clerk/nextjs";
export default function Page(){return <main className="grid min-h-dvh place-items-center p-4"><SignUp path="/sign-up" routing="path" signInUrl="/sign-in" fallbackRedirectUrl="/dashboard"/></main>;}

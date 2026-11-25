import { SignIn } from "@clerk/nextjs";
export default function Page(){return <main className="grid min-h-dvh place-items-center p-4"><SignIn path="/sign-in" routing="path" signUpUrl="/sign-up" fallbackRedirectUrl="/dashboard"/></main>;}

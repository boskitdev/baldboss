"use client";
export default function ErrorPage({reset}:{error:Error & {digest?:string};reset:()=>void}){return <main className="p-8"><h1>Something went wrong.</h1><button className="text-yellow-400" onClick={reset}>Try again</button></main>;}

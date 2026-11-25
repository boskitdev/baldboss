import "server-only";
// Live requests are intentionally disabled until provider contracts and termination are verified.
export function requireNapsterCredential(){const key=process.env.NAPSTER_API;if(!key)throw new Error("Napster is not configured");return key;}

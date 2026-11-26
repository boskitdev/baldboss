import "server-only";
import { createNapsterReadClient } from "./rest-core";
export function requireNapsterCredential(){const key=process.env.NAPSTER_API;if(!key)throw new Error("Napster is not configured");return key;}
export function getNapsterReadClient(){return createNapsterReadClient(requireNapsterCredential());}
// Connection creation intentionally absent until the independent termination/admission gates are verified.

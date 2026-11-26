import { z } from "zod";
const reserved = new Set(["admin","api","new","edit","settings","default","sign-in","sign-up","dashboard","health","login","logout"]);
export const slugSchema = z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).refine(v=>!reserved.has(v),"Reserved slug");
export const slugNamespaceSchema=z.enum(["bosses","criteria","rubrics"]);
export type SlugNamespace=z.infer<typeof slugNamespaceSchema>;
export const slugAvailabilitySchema=z.object({namespace:slugNamespaceSchema,slug:slugSchema,excludeId:z.uuid().optional()});

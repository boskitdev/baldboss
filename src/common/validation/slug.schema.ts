import { z } from "zod";
const reserved = new Set(["admin","api","new","edit","settings","default","sign-in","sign-up"]);
export const slugSchema = z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).refine(v=>!reserved.has(v),"Reserved slug");

import "server-only";
import {neon} from "@neondatabase/serverless";
import {drizzle} from "drizzle-orm/neon-http";
import { databaseUrl } from "./target.server";
import * as schema from "./schema";
export function getDatabase(){const url=databaseUrl();return drizzle(neon(url), { schema });}

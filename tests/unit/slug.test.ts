import {expect,test} from "vitest";
import {slugify} from "../../src/common/utils/slug";
import {slugSchema} from "../../src/common/validation/slug.schema";
test("slug normalization",()=>expect(slugify(" Café Test ")).toBe("cafe-test"));
test("reserved and malformed slugs",()=>{expect(slugSchema.safeParse("admin").success).toBe(false);expect(slugSchema.safeParse("a--b").success).toBe(false);});

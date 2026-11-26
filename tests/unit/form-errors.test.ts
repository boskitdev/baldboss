import { expect,test } from "vitest";
import { formError,isDuplicateSlug } from "../../src/common/validation/form-errors";
import { slugAvailabilitySchema } from "../../src/common/validation/slug.schema";
test("namespace, reserved slug and edit exclusion validated",()=>{
 expect(slugAvailabilitySchema.safeParse({namespace:"criteria",slug:"customer-problem"}).success).toBe(true);
 expect(slugAvailabilitySchema.safeParse({namespace:"users",slug:"customer-problem"}).success).toBe(false);
 expect(slugAvailabilitySchema.safeParse({namespace:"rubrics",slug:"admin"}).success).toBe(false);
 expect(slugAvailabilitySchema.safeParse({namespace:"bosses",slug:"nice",excludeId:"invalid"}).success).toBe(false);
});
test("only known duplicate slug constraints get a field error",()=>{
 expect(formError({cause:{code:"23505",constraint:"criteria_slug_unique"}}).field).toBe("slug");
 expect(isDuplicateSlug({code:"23505",constraint:"users_clerk_user_id_unique"})).toBe(false);
});

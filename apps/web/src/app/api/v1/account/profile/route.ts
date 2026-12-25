import { getOwnProfile, publicUser, updateOwnProfile } from "@ava-otp/core";
import { assertSameOrigin, handleError, json, readJson, ApiError } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    return json({ profile: await getOwnProfile(user.id) });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request);
    const patch: Record<string, unknown> = {};
    if (typeof body.name === "string") patch.name = body.name;
    if (typeof body.email === "string" || body.email === null) patch.email = body.email;
    if (typeof body.companyName === "string" || body.companyName === null) patch.companyName = body.companyName;
    if (typeof body.country === "string" || body.country === null) patch.country = body.country;
    if (typeof body.address === "string" || body.address === null) patch.address = body.address;
    if (typeof body.timezone === "string") patch.timezone = body.timezone;
    if (body.preferredLanguage === "en" || body.preferredLanguage === "bn") patch.preferredLanguage = body.preferredLanguage;
    if (Object.keys(patch).length === 0) throw new ApiError(400, "NO_CHANGES", "No profile fields were provided.");
    const updated = await updateOwnProfile(user, patch);
    return json({ user: publicUser(updated), profile: await getOwnProfile(user.id) });
  } catch (error) {
    return handleError(error);
  }
}

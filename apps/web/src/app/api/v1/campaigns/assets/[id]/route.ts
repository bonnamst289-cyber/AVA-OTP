import { getCampaignAssetForUser } from "@ava-otp/core";
import { ApiError, handleError } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const asset = await getCampaignAssetForUser(user.id, id);
    if (!asset) throw new ApiError(404, "ASSET_NOT_FOUND", "Audio asset not found.");
    return new Response(new Uint8Array(asset.data), {
      headers: {
        "Content-Type": asset.mimeType,
        "Content-Length": String(asset.data.length),
        "Content-Disposition": `inline; filename="${asset.fileName.replace(/[^\w.\- ]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(asset.fileName)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return handleError(error);
  }
}

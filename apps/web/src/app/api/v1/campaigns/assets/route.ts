import { deleteCampaignAsset, listCampaignAssets, saveCampaignAsset } from "@ava-otp/core";
import { assertSameOrigin, ApiError, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    const rows = await listCampaignAssets(user.id);
    return json({
      assets: rows.map((a: any) => ({
        id: a.id,
        fileName: a.file_name,
        mimeType: a.mime_type,
        sizeBytes: Number(a.size_bytes),
        sha256: a.sha256,
        createdAt: a.created_at,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const body = await readJson(request, 12 * 1024 * 1024);
    const data = typeof body.data === "string" ? Buffer.from(body.data, "base64") : Buffer.alloc(0);
    const asset = await saveCampaignAsset(user, {
      fileName: String(body.fileName ?? ""),
      mimeType: String(body.mimeType ?? ""),
      data,
    });
    return json({ asset }, { status: 201 });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const url = new URL(request.url);
    const id = url.searchParams.get("id") ?? "";
    if (!id) throw new ApiError(400, "MISSING_ID", "Asset id is required.");
    await deleteCampaignAsset(user, id);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}

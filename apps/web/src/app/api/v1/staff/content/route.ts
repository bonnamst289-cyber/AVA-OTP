import {
  assertStaff,
  createFaq,
  deleteAnnouncement,
  deleteFaq,
  listAnnouncements,
  listContactMessages,
  listFaqs,
  listSiteContent,
  saveAnnouncement,
  updateContactMessageStatus,
  updateFaq,
  updateSiteContent,
} from "@ava-otp/core";
import { ApiError, assertSameOrigin, handleError, json, readJson } from "@/lib/http";
import { requireApiUser } from "@/lib/session";

export async function GET() {
  try {
    const user = await requireApiUser();
    assertStaff(user);
    const [pages, faqs, announcements, contacts] = await Promise.all([
      listSiteContent({ includeUnpublished: true }),
      listFaqs({ includeUnpublished: true }),
      listAnnouncements({ includeUnpublished: true, limit: 100 }),
      listContactMessages(user, { limit: 100 }),
    ]);
    return json({ pages, faqs, announcements, contacts });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    const body = await readJson(request);
    if (body.kind === "faq") {
      const faq = await createFaq(user, {
        question: String(body.question ?? ""),
        answer: String(body.answer ?? ""),
        category: typeof body.category === "string" ? body.category : undefined,
        language: typeof body.language === "string" ? body.language : "en",
        sortOrder: typeof body.sortOrder === "number" ? body.sortOrder : undefined,
        status: typeof body.status === "string" ? body.status : "published",
      });
      return json({ faq }, { status: 201 });
    }
    if (body.kind === "announcement") {
      const announcement = await saveAnnouncement(user, {
        id: typeof body.id === "string" ? body.id : null,
        title: String(body.title ?? ""),
        slug: typeof body.slug === "string" ? body.slug : undefined,
        excerpt: typeof body.excerpt === "string" ? body.excerpt : null,
        body: String(body.body ?? ""),
        category: typeof body.category === "string" ? body.category : undefined,
        status: typeof body.status === "string" ? body.status : "published",
      });
      return json({ announcement }, { status: 201 });
    }
    throw new ApiError(400, "INVALID_KIND", "kind must be 'faq' or 'announcement'.");
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    const body = await readJson(request);
    if (body.kind === "page") {
      const slug = typeof body.slug === "string" ? body.slug : "";
      if (!slug) throw new ApiError(400, "INVALID_SLUG", "slug is required.");
      const page = await updateSiteContent(user, slug, (body.patch ?? {}) as Record<string, any>);
      return json({ page });
    }
    if (body.kind === "faq") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) throw new ApiError(400, "INVALID_ID", "id is required.");
      const faq = await updateFaq(user, id, (body.patch ?? {}) as Record<string, any>);
      return json({ faq });
    }
    if (body.kind === "contact") {
      const id = typeof body.id === "string" ? body.id : "";
      const status = typeof body.status === "string" ? body.status : "";
      if (!id || !status) throw new ApiError(400, "INVALID_INPUT", "id and status are required.");
      const message = await updateContactMessageStatus(user, id, status);
      return json({ message });
    }
    throw new ApiError(400, "INVALID_KIND", "kind must be 'page', 'faq', or 'contact'.");
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    assertStaff(user);
    const url = new URL(request.url);
    const kind = url.searchParams.get("kind");
    const id = url.searchParams.get("id") || "";
    if (!id) throw new ApiError(400, "INVALID_ID", "id is required.");
    if (kind === "faq") {
      await deleteFaq(user, id);
      return json({ ok: true });
    }
    if (kind === "announcement") {
      await deleteAnnouncement(user, id);
      return json({ ok: true });
    }
    throw new ApiError(400, "INVALID_KIND", "kind must be 'faq' or 'announcement'.");
  } catch (error) {
    return handleError(error);
  }
}

import { listAnnouncements, listContactMessages, listFaqs } from "@ava-otp/core";
import { requireStaff } from "@/lib/session";
import { StaffContentClient } from "@/components/staff-content-client";

export const dynamic = "force-dynamic";

export default async function StaffContentPage() {
  const user = await requireStaff(["site.manage"]);
  const [faqs, announcements, contacts] = await Promise.all([
    listFaqs({ includeUnpublished: true }),
    listAnnouncements({ includeUnpublished: true, limit: 100 }),
    listContactMessages(user, { limit: 100 }),
  ]);
  return (
    <StaffContentClient
      initialFaqs={faqs}
      initialAnnouncements={announcements}
      initialContacts={contacts.rows}
    />
  );
}

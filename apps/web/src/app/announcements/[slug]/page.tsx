import { AnnouncementDetail } from "@/components/announcement-detail";

export const dynamic = "force-dynamic";

export default async function AnnouncementPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <AnnouncementDetail slug={slug} />;
}

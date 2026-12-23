import { expect, it, vi } from "vitest";
import { getAdminModerationQueue } from "@/features/admin/moderation/queries";
import { defaultAdminModerationFilters, filterAdminModerationItems } from "@/features/admin/moderation/filters";

const findArticles = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    article: { findMany: findArticles, count: async () => 0 },
    comment: { findMany: async () => [], count: async () => 0 },
    communityReport: { findMany: async () => [], count: async () => 0 }
  }
}));

it("keeps unreported published UAT articles separate and opt-in", async () => {
  findArticles.mockResolvedValueOnce([]).mockResolvedValueOnce([{
    id: "fixture", title: "[UAT] sample", body: "sample", author: { displayName: "staff" },
    status: "published", createdAt: new Date()
  }]);
  const { items } = await getAdminModerationQueue();
  expect(findArticles).toHaveBeenNthCalledWith(2, expect.objectContaining({
    where: { status: "published", title: { startsWith: "[UAT]" }, reports: { none: { status: "pending" } } },
    take: 25
  }));
  expect(filterAdminModerationItems(items, defaultAdminModerationFilters)).toEqual([]);
  expect(filterAdminModerationItems(items, { ...defaultAdminModerationFilters, includeTestItems: true }))
    .toMatchObject([{ id: "fixture", reportId: null, status: "published" }]);
});

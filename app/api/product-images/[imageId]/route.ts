import { hasActiveProductImageAdminSession } from "@/features/admin/products/image-access";
import { productImageHref, productImageIdPattern } from "@/features/products/image-upload-policy";
import { readProductImage } from "@/features/products/image-storage";
import { getCurrentSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = {
  "Cache-Control": "private, no-store",
  "Vary": "Cookie",
  "X-Content-Type-Options": "nosniff"
};

export async function GET(_request: Request, { params }: { params: Promise<{ imageId: string }> }) {
  const { imageId } = await params;
  if (!productImageIdPattern.test(imageId)) return new Response(null, { status: 404, headers });
  const imageUrl = productImageHref(imageId);

  try {
    const published = await prisma.product.findFirst({ where: { imageUrl, status: "active" }, select: { id: true } });
    if (!published) {
      const canView = await hasActiveProductImageAdminSession(await getCurrentSession());
      if (!canView || !await prisma.product.findFirst({ where: { imageUrl }, select: { id: true } })) {
        return new Response(null, { status: 404, headers });
      }
    }

    const bytes = await readProductImage(imageId);
    return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": "image/webp" } });
  } catch {
    return new Response(null, { status: 404, headers });
  }
}

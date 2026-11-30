import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/product-images/[imageId]/route";
import { prepareProductImage } from "@/features/products/image-storage";

const mocks = vi.hoisted(() => ({
  product: vi.fn(),
  user: vi.fn(),
  session: vi.fn()
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: {
  product: { findFirst: mocks.product },
  user: { findFirst: mocks.user }
} }));
vi.mock("@/lib/auth/session", () => ({ getCurrentSession: mocks.session }));

describe("managed product images", () => {
  let directory: string;
  let photo: File;

  beforeEach(async () => {
    vi.resetAllMocks();
    directory = await mkdtemp(path.join(tmpdir(), "ce-product-img-"));
    vi.stubEnv("PRODUCT_IMAGE_UPLOAD_DIR", directory);
    const png = await sharp({ create: { width: 12, height: 8, channels: 3, background: "#135f6a" } }).png().toBuffer();
    photo = new File([new Uint8Array(png)], "sample.png", { type: "image/png" });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  async function imageRequest(url: string) {
    return GET(new Request("http://localhost" + url), { params: Promise.resolve({ imageId: url.split("/").at(-1)! }) });
  }

  it("normalizes an uploaded PNG and serves the linked active product image", async () => {
    const upload = await prepareProductImage(photo);
    mocks.product.mockResolvedValueOnce({ id: "public-product" });
    const result = await imageRequest(upload.url);
    expect(result.status).toBe(200);
    expect(result.headers.get("Content-Type")).toBe("image/webp");
    expect(result.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await sharp(Buffer.from(await result.arrayBuffer())).metadata()).toMatchObject({ format: "webp", width: 12, height: 8 });
    expect(mocks.product).toHaveBeenCalledWith({ where: { imageUrl: upload.url, status: "active" }, select: { id: true } });
    expect(mocks.session).not.toHaveBeenCalled();
    await upload.cleanup();
    expect(await readdir(directory)).toEqual([]);
  });

  it("requires a live Admin session for images without an active product link", async () => {
    const upload = await prepareProductImage(photo);
    mocks.product.mockResolvedValue(null);
    mocks.session.mockResolvedValue(null);
    expect((await imageRequest(upload.url)).status).toBe(404);

    mocks.session.mockResolvedValue({ role: "admin", userId: "admin-1", sessionId: "s1" });
    mocks.user.mockResolvedValue(null);
    expect((await imageRequest(upload.url)).status).toBe(404);

    mocks.user.mockResolvedValue({ id: "admin-1" });
    mocks.product.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "draft-product" });
    expect((await imageRequest(upload.url)).status).toBe(200);
    expect(mocks.product).toHaveBeenLastCalledWith({ where: { imageUrl: upload.url }, select: { id: true } });
  });

  it("rejects invalid images and unrecognized IDs", async () => {
    const corrupt = new File(["not a jpeg"], "bad.jpg", { type: "image/jpeg" });
    await expect(prepareProductImage(corrupt)).rejects.toThrow(/ไฟล์นี้ไม่ใช่รูป/);
    expect(await readdir(directory)).toEqual([]);
    expect((await imageRequest("/api/product-images/not-an-id")).status).toBe(404);
    expect(mocks.product).not.toHaveBeenCalled();
  });
});

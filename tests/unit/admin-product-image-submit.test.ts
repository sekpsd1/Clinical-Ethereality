import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/admin/products/image-upload/route";
import { maxProductImageBytes } from "@/features/products/image-upload-policy";

const mocks = vi.hoisted(() => ({ active: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getCurrentSession: async () => null }));
vi.mock("@/features/admin/products/image-access", () => ({ hasActiveProductImageAdminSession: mocks.active }));
vi.mock("@/features/admin/products/actions", () => ({ upsertProductAction: mocks.save }));

function request(bytes: number) {
  const body = new FormData();
  body.set("productId", "example-product");
  body.set("name", "ยาทดสอบ");
  body.set("imageFile", new File([new Uint8Array(bytes)], "ตัวอย่าง.jpg", { type: "image/jpeg" }));
  body.set("category", "medicine");
  body.set("requiresPrescription", "on");
  return new Request("http://localhost/api/admin/products/image-upload", {
    method: "POST", headers: { "X-Product-Upload": "1" }, body
  });
}

describe("catalog image submission", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.active.mockResolvedValue(true);
    mocks.save.mockResolvedValue({ status: "success", message: "อัปเดตสินค้าแล้ว" });
  });

  it("passes the whole edit, including fields following a large image, to the product action", async () => {
    expect((await POST(request(maxProductImageBytes))).status).toBe(200);
    const form: FormData = mocks.save.mock.calls[0][1];
    expect(form.get("productId")).toBe("example-product");
    expect(form.get("name")).toBe("ยาทดสอบ");
    expect(form.get("category")).toBe("medicine");
    expect(form.get("requiresPrescription")).toBe("on");
    expect(form.get("imageFile")).toMatchObject({ size: maxProductImageBytes, type: "image/jpeg" });
  });

  it("requires both the upload header and a live admin session", async () => {
    const missingHeader = request(1);
    missingHeader.headers.delete("X-Product-Upload");
    expect((await POST(missingHeader)).status).toBe(403);
    mocks.active.mockResolvedValue(false);
    expect((await POST(request(1))).status).toBe(403);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("rejects an empty image and an oversized multipart stream before saving", async () => {
    expect((await POST(request(0))).status).toBe(400);
    expect((await POST(request(maxProductImageBytes + 256 * 1024))).status).toBe(413);
    expect(mocks.save).not.toHaveBeenCalled();
  });
});

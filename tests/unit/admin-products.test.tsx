import { renderToStaticMarkup } from "react-dom/server";
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminProductItem, AdminProductsData } from "@/features/admin/products/types";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  productCreate: vi.fn(),
  liveAdmin: vi.fn(),
  prepareImage: vi.fn(),
  productUpdate: vi.fn(),
  requireAdminSession: vi.fn(),
  revalidatePath: vi.fn(),
  transaction: vi.fn(),
  writeAuditLog: vi.fn()
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $transaction: mocks.transaction
  }
}));

vi.mock("@/lib/auth/guards", () => ({
  requireAdminSession: mocks.requireAdminSession
}));

vi.mock("@/lib/audit/audit-log", () => ({
  writeAuditLog: mocks.writeAuditLog
}));

vi.mock("@/features/admin/products/image-access", () => ({
  hasActiveProductImageAdminSession: mocks.liveAdmin
}));

vi.mock("@/features/products/image-storage", () => ({
  ProductImageError: class extends Error {},
  prepareProductImage: mocks.prepareImage
}));

import { AdminProducts } from "@/features/admin/AdminProducts";
import { archiveProductAction, upsertProductAction } from "@/features/admin/products/actions";

function createProduct(overrides: Partial<AdminProductItem> = {}): AdminProductItem {
  return {
    id: "product-1",
    name: "HPV Self-Swab Kit",
    slug: "hpv-self-swab-kit",
    category: "health-equipment",
    categoryLabel: "อุปกรณ์สุขภาพ",
    shortDescription: "ชุดเก็บตัวอย่างด้วยตนเอง",
    description: "รายละเอียดสินค้า",
    usageInstructions: "",
    fdaNumber: "",
    warnings: "",
    storageInstructions: "",
    controlledOrRestricted: false,
    specialFulfillmentNotes: "",
    imageUrl: "/images/products/self-swab.png",
    price: "1490.00",
    status: "active",
    requiresPrescription: false,
    inventoryAvailableQuantity: 8,
    inventoryLowStockThreshold: 2,
    updatedAt: "13 ส.ค. 2569 10:00",
    ...overrides
  };
}

function createData(products: AdminProductItem[]): AdminProductsData {
  return {
    products,
    summary: {
      active: products.filter((product) => product.status === "active").length,
      draft: products.filter((product) => product.status === "draft").length,
      prescriptionRequired: products.filter((product) => product.requiresPrescription).length
    }
  };
}

describe("AdminProducts catalog UX", () => {
  it("groups the image-led catalog by category without rendering a form for every card", () => {
    const html = renderToStaticMarkup(
      <AdminProducts
        data={createData([
          createProduct(),
          createProduct({
            id: "product-2",
            name: "Calm Skin Gel",
            slug: "calm-skin-gel",
            category: "skincare",
            categoryLabel: "ดูแลผิวและสกินแคร์",
            imageUrl: "",
            inventoryAvailableQuantity: 0,
            status: "draft"
          })
        ])}
      />
    );

    expect(html).toContain("อุปกรณ์สุขภาพ");
    expect(html).toContain("ดูแลผิวและสกินแคร์");
    expect(html).toContain('alt="HPV Self-Swab Kit"');
    expect(html).toContain("สต็อก 8");
    expect(html).toContain("หมดสต็อก");
    expect(html).toContain('aria-label="แก้ไข HPV Self-Swab Kit"');
    expect(html).not.toContain('name="slug"');
  });

  it("does not offer archive again for an already archived product", () => {
    const html = renderToStaticMarkup(
      <AdminProducts data={createData([createProduct({ status: "archived" })])} />
    );

    expect(html).toContain("เก็บถาวร");
    expect(html).not.toContain('aria-label="เก็บถาวร HPV Self-Swab Kit"');
  });
});

describe("Admin catalog actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAdminSession.mockResolvedValue({ userId: "admin-1", role: "admin" });
    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<void>) =>
      callback({
        product: {
          findUnique: mocks.findUnique,
          create: mocks.productCreate,
          update: mocks.productUpdate
        }
      })
    );
    mocks.findUnique.mockResolvedValue({ id: "product-1", slug: "hpv-self-swab-kit", status: "active" });
    mocks.productCreate.mockImplementation(async ({ data }) => ({ ...data, id: "new-product" }));
    mocks.liveAdmin.mockResolvedValue(true);
    mocks.productUpdate.mockResolvedValue({});
  });

  function draftProductForm(slug = "") {
    const formData = new FormData();
    formData.set("name", "สินค้าจำลองสำหรับใบสั่งยา");
    formData.set("slug", slug);
    formData.set("category", "medicine");
    formData.set("price", "0.00");
    formData.set("status", "draft");
    formData.set("requiresPrescription", "on");
    return formData;
  }

  it("creates a Thai-named draft without a custom slug, keeps the prescription flag and starts at zero stock", async () => {
    const result = await upsertProductAction({ status: "idle", message: "" }, draftProductForm());

    expect(result).toEqual({ status: "success", message: "สร้างสินค้าแล้ว" });
    expect(mocks.productCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        slug: expect.stringMatching(/^product-[a-f0-9-]{36}$/),
        price: "0.00",
        status: "draft",
        requiresPrescription: true,
        inventory: { create: { quantity: 0, reservedQuantity: 0, lowStockThreshold: 0 } }
      })
    });
  });

  it("returns the slug error without writing when a custom slug is invalid", async () => {
    const result = await upsertProductAction({ status: "idle", message: "" }, draftProductForm("ยา ตัวอย่าง"));
    expect(result).toMatchObject({ status: "error", fieldErrors: { slug: [expect.stringContaining("clinic-product-01")] } });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("requires a slug on edit to avoid changing an existing product URL when the field is erased", async () => {
    const formData = draftProductForm();
    formData.set("productId", "product-1");
    const result = await upsertProductAction({ status: "idle", message: "" }, formData);
    expect(result).toMatchObject({ status: "error", fieldErrors: { slug: [expect.any(String)] } });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("reports a duplicate custom slug at its field", async () => {
    mocks.productCreate.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Unique constraint", {
      code: "P2002", clientVersion: "test", meta: { target: "Product_slug_key" }
    }));
    const result = await upsertProductAction({ status: "idle", message: "" }, draftProductForm("duplicate-slug"));
    expect(result).toMatchObject({ status: "error", fieldErrors: { slug: ["กรุณาใช้รหัสลิงก์อื่น"] } });
    expect(mocks.writeAuditLog).not.toHaveBeenCalled();
  });

  it("only saves uploaded files for an active Admin and removes the new file if persistence fails", async () => {
    const formData = draftProductForm();
    formData.set("imageFile", new File(["synthetic"], "photo.jpg", { type: "image/jpeg" }));
    mocks.liveAdmin.mockResolvedValueOnce(false);
    expect(await upsertProductAction({ status: "idle", message: "" }, formData)).toMatchObject({ status: "error" });
    expect(mocks.prepareImage).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();

    const cleanup = vi.fn();
    const url = "/api/product-images/8b0e4b18-c66b-47d7-8aad-8b4a9470cfad";
    mocks.prepareImage.mockResolvedValueOnce({ url, cleanup });
    mocks.productCreate.mockRejectedValueOnce(new Error("Database unavailable"));
    expect(await upsertProductAction({ status: "idle", message: "" }, formData)).toMatchObject({ status: "error" });
    expect(mocks.productCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ imageUrl: url }) });
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("does not let a new product link directly to an existing managed upload", async () => {
    const formData = draftProductForm();
    formData.set("imageUrl", "/api/product-images/8b0e4b18-c66b-47d7-8aad-8b4a9470cfad");
    expect(await upsertProductAction({ status: "idle", message: "" }, formData)).toMatchObject({ status: "error" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("changes only the product status and records an audit entry", async () => {
    const formData = new FormData();
    formData.set("productId", "product-1");

    const result = await archiveProductAction({ status: "idle", message: "" }, formData);

    expect(result).toEqual({ status: "success", message: "เก็บสินค้าถาวรแล้ว" });
    expect(mocks.productUpdate).toHaveBeenCalledWith({
      where: { id: "product-1" },
      data: { status: "archived" }
    });
    expect(mocks.writeAuditLog).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actorId: "admin-1",
        action: "product.archive",
        entityType: "product",
        entityId: "product-1"
      })
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/products");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/store");
  });

  it("does not start a transaction when the admin guard rejects the caller", async () => {
    mocks.requireAdminSession.mockRejectedValueOnce(new Error("Admin access required."));
    const formData = new FormData();
    formData.set("productId", "product-1");

    await expect(archiveProductAction({ status: "idle", message: "" }, formData)).rejects.toThrow(
      "Admin access required."
    );
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});

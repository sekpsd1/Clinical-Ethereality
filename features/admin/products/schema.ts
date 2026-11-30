import { z } from "zod";
import { productCategories } from "@/features/products/categories";

const priceField = z.coerce.number({ invalid_type_error: "กรุณากรอกราคาเป็นตัวเลข" })
  .min(0, "ราคาต้องไม่ติดลบ").max(999999, "ราคาต้องไม่เกิน 999,999 บาท");
const productSlugField = z.string().trim()
  .min(2, "รหัสลิงก์ต้องมีอย่างน้อย 2 ตัวอักษร")
  .max(140, "รหัสลิงก์ต้องไม่เกิน 140 ตัวอักษร")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "ใช้ a–z ตัวพิมพ์เล็ก ตัวเลข หรือขีดกลางระหว่างคำ เช่น clinic-product-01");
const productCategoryValues = productCategories.map((category) => category.value) as [
  (typeof productCategories)[number]["value"],
  ...(typeof productCategories)[number]["value"][]
];

export const upsertProductSchema = z.object({
  productId: z.string().optional(),
  name: z.string({ required_error: "กรุณากรอกชื่อสินค้า" }).trim()
    .min(2, "ชื่อสินค้าต้องมีอย่างน้อย 2 ตัวอักษร")
    .max(120, "ชื่อสินค้าต้องไม่เกิน 120 ตัวอักษร"),
  slug: z.preprocess(value => typeof value === "string" && value.trim() === "" ? undefined : value, productSlugField.optional()),
  category: z.enum(productCategoryValues),
  shortDescription: z.string().trim().max(300).optional(),
  description: z.string().trim().max(5000).optional(),
  usageInstructions: z.string().trim().max(3000).optional(),
  fdaNumber: z.string().trim().max(120).optional(),
  warnings: z.string().trim().max(3000).optional(),
  storageInstructions: z.string().trim().max(2000).optional(),
  specialFulfillmentNotes: z.string().trim().max(2000).optional(),
  imageUrl: z.string().trim().max(500).optional(),
  price: priceField,
  status: z.enum(["draft", "active", "archived"]),
  requiresPrescription: z.preprocess((value) => value === "on" || value === "true", z.boolean()),
  controlledOrRestricted: z.preprocess((value) => value === "on" || value === "true", z.boolean())
}).superRefine(({ productId, slug }, context) => {
  if (productId && !slug) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ["slug"], message: "กรุณากรอกรหัสลิงก์เดิมหรือระบุรหัสใหม่" });
  }
});

export const archiveProductSchema = z.object({
  productId: z.string().trim().min(1).max(191)
});

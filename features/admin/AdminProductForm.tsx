"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Save, Upload } from "lucide-react";
import { upsertProductAction } from "@/features/admin/products/actions";
import { productCategories } from "@/features/products/categories";
import { getProductImageSelectionError, productImageMimeTypes } from "@/features/products/image-upload-policy";
import { cn } from "@/lib/design-system/variants";
import type { AdminProductActionState } from "@/features/admin/products/actions";
import type { AdminProductItem } from "@/features/admin/products/types";

type AdminProductFormProps = {
  onSaved?: () => void;
  product?: AdminProductItem;
};

const initialActionState: AdminProductActionState = {
  status: "idle",
  message: ""
};

export function AdminProductForm({ onSaved, product }: AdminProductFormProps) {
  const router = useRouter();
  const [state, action, isPending] = useActionState(async (previous: AdminProductActionState, data: FormData): Promise<AdminProductActionState> => {
    if (!data.has("imageFile")) return upsertProductAction(previous, data);
    try {
      const response = await fetch("/api/admin/products/image-upload", {
        method: "POST",
        headers: { "X-Product-Upload": "1" },
        body: data
      });
      const result: AdminProductActionState = await response.json();
      if (response.ok && result.status === "success") router.refresh();
      return result;
    } catch {
      return { status: "error", message: "ยังยืนยันผลการบันทึกไม่ได้ กรุณาตรวจรายการสินค้าอีกครั้ง" };
    }
  }, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const values = {
    name: product?.name ?? "",
    slug: product?.slug ?? "",
    category: product?.category ?? "other",
    imageUrl: product?.imageUrl ?? "",
    shortDescription: product?.shortDescription ?? "",
    description: product?.description ?? "",
    usageInstructions: product?.usageInstructions ?? "",
    fdaNumber: product?.fdaNumber ?? "",
    price: product?.price ?? "0.00",
    warnings: product?.warnings ?? "",
    storageInstructions: product?.storageInstructions ?? "",
    specialFulfillmentNotes: product?.specialFulfillmentNotes ?? "",
    status: product?.status ?? "draft"
  };

  function field(name: keyof typeof values): ProductFormField {
    return {
      name,
      defaultValue: values[name],
      error: state.fieldErrors?.[name]?.[0]
    };
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;
    // Dispatch explicitly so a resolved validation error does not reset the form.
    const data = new FormData(event.currentTarget);
    // An untouched file input serializes as an empty attachment.
    const imageInput = event.currentTarget.elements.namedItem("imageFile");
    if (imageInput instanceof HTMLInputElement && !imageInput.files?.length) data.delete("imageFile");
    startTransition(() => action(data));
  }

  useEffect(() => {
    if (state.status === "success") {
      onSaved?.();
    }
  }, [onSaved, state.status]);

  useEffect(() => {
    if (state.fieldErrors) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state.fieldErrors]);

  const { error: categoryError, ...categoryField } = field("category");
  const { error: statusError, ...statusField } = field("status");

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="rounded-[8px] border border-border bg-white/85 p-4 shadow-payment-card">
      {product ? <input type="hidden" name="productId" value={product.id} /> : null}
      <div className="grid gap-3">
        <TextField {...field("name")} label="ชื่อสินค้า" placeholder="ชื่อสินค้า" required />
        <TextField
          {...field("slug")}
          label="รหัสลิงก์สินค้า (Slug)"
          placeholder="clinical-product-name"
          hint={product ? "ใช้ a–z ตัวพิมพ์เล็ก ตัวเลข หรือขีดกลางระหว่างคำ" : "เว้นว่างเพื่อให้ระบบสร้างให้ หรือกรอกด้วย a–z ตัวพิมพ์เล็ก ตัวเลข หรือขีดกลางระหว่างคำ"}
          required={Boolean(product)}
        />
        <label>
          <span className="block text-[13px] font-bold text-muted">หมวดหมู่สินค้า</span>
          <select
            className="mt-1 h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm font-bold text-text outline-none transition focus:border-primary"
            {...categoryField}
            aria-invalid={categoryError ? true : undefined}
            aria-describedby={categoryError ? "category-error" : undefined}
          >
            {productCategories.map((category) => (
              <option key={category.value} value={category.value}>
                {category.label}
              </option>
            ))}
          </select>
          <ProductFieldError name="category" error={categoryError} />
        </label>
        <ProductImageField field={field("imageUrl")} uploadError={state.fieldErrors?.imageFile?.[0]} />
        <TextAreaField
          label="รายละเอียดย่อ"
          {...field("shortDescription")}
          placeholder="ข้อความสั้นสำหรับการ์ดสินค้า ไม่เกิน 300 ตัวอักษร"
          minHeightClass="min-h-16"
        />
        <TextAreaField
          label="รายละเอียดเต็ม"
          {...field("description")}
          placeholder="ข้อมูลสินค้าฉบับเต็มสำหรับหน้ารายละเอียด"
        />
        <TextAreaField
          label="วิธีใช้"
          {...field("usageInstructions")}
          placeholder="วิธีใช้ ปริมาณ และความถี่ตามข้อมูลที่ได้รับอนุมัติ"
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="เลข อย."
            {...field("fdaNumber")}
            placeholder="เว้นว่างหากรอยืนยัน"
          />
          <TextField {...field("price")} label="ราคา" placeholder="0.00" type="number" />
        </div>
        <TextAreaField
          label="คำเตือน / ข้อห้ามใช้"
          {...field("warnings")}
          placeholder="อาการแพ้ กลุ่มที่ไม่ควรใช้ และข้อควรระวัง"
        />
        <TextAreaField
          label="การเก็บรักษา"
          {...field("storageInstructions")}
          placeholder="อุณหภูมิ แสง ความชื้น และข้อกำหนดการเก็บรักษา"
          minHeightClass="min-h-16"
        />
        <TextAreaField
          label="หมายเหตุการจัดเตรียม / จัดส่ง"
          {...field("specialFulfillmentNotes")}
          placeholder="เช่น ต้องควบคุมอุณหภูมิ หรือมีขั้นตอนแพ็กเฉพาะ"
          minHeightClass="min-h-16"
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <span className="block text-[13px] font-bold text-muted">สถานะ</span>
            <select
              className="mt-1 h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm font-bold text-text outline-none transition focus:border-primary"
              {...statusField}
              aria-invalid={statusError ? true : undefined}
              aria-describedby={statusError ? "status-error" : undefined}
            >
              <option value="draft">ฉบับร่าง</option>
              <option value="active">เผยแพร่</option>
              <option value="archived">เก็บถาวร</option>
            </select>
            <ProductFieldError name="status" error={statusError} />
          </label>
          <div className="flex flex-col justify-end gap-2 pb-1">
            <label className="flex min-w-0 items-center gap-2 text-xs font-bold text-muted">
              <input
                className="size-4 rounded border-border text-primary"
                defaultChecked={product?.requiresPrescription ?? false}
                name="requiresPrescription"
                type="checkbox"
                aria-describedby="requires-prescription-hint"
              />
              ต้องใช้ใบสั่งยา
            </label>
            <p id="requires-prescription-hint" className="pl-6 text-[11px] leading-4 text-muted">
              ลูกค้าต้องใช้ใบสั่งยาที่แพทย์ออกในระบบเพื่อสั่งซื้อ
            </p>
            <label className="flex min-w-0 items-center gap-2 text-xs font-bold text-muted">
              <input
                className="size-4 rounded border-border text-primary"
                defaultChecked={product?.controlledOrRestricted ?? false}
                name="controlledOrRestricted"
                type="checkbox"
              />
              สินค้าควบคุม/จำกัด
            </label>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
          <p className="text-[11px] font-semibold text-muted">ตรวจข้อมูลก่อนบันทึกทุกครั้ง</p>
          <SubmitButton label={product ? "บันทึกสินค้า" : "สร้างสินค้า"} pending={isPending} />
        </div>
      </div>
      {state.status !== "idle" ? (
        <p
          className={cn(
            "mt-3 text-right text-[11px] font-semibold leading-4",
            state.status === "success" ? "text-success" : "text-danger"
          )}
          role="status"
        >
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

type ProductFormField = {
  name: string;
  defaultValue: string;
  error?: string;
};

function ProductFieldError({ name, error }: Pick<ProductFormField, "name" | "error">) {
  return error ? <span id={`${name}-error`} className="mt-1 block text-[11px] font-semibold text-danger">{error}</span> : null;
}

function TextAreaField({
  error,
  label,
  minHeightClass = "min-h-24",
  placeholder,
  ...field
}: ProductFormField & {
  label: string;
  minHeightClass?: string;
  placeholder: string;
}) {
  return (
    <label>
      <span className="block text-[13px] font-bold text-muted">{label}</span>
      <textarea
        className={cn(
          "mt-1 w-full resize-y rounded-[8px] border border-border bg-white px-3 py-2 text-sm leading-5 text-text outline-none transition focus:border-primary",
          minHeightClass
        )}
        {...field}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${field.name}-error` : undefined}
        placeholder={placeholder}
      />
      <ProductFieldError name={field.name} error={error} />
    </label>
  );
}

function ProductImageField({ field, uploadError }: { field: ProductFormField; uploadError?: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const error = selectionError ?? uploadError;

  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview);
  }, [preview]);

  return (
    <div className="grid gap-2">
      <div className="rounded-[8px] border border-dashed border-primary/30 bg-primary/5 px-3 py-3">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-white px-3 py-2 text-xs font-bold text-primary shadow-chip focus-within:outline focus-within:outline-2 focus-within:outline-primary">
          <Upload aria-hidden="true" className="size-4" strokeWidth={2.1} />
          เลือกไฟล์รูปสินค้า
          <input
            ref={inputRef}
            name="imageFile"
            accept={productImageMimeTypes.join(",")}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "product-image-hint imageFile-error" : "product-image-hint"}
            className="sr-only"
            type="file"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              const message = file ? getProductImageSelectionError(file) : null;
              event.currentTarget.setCustomValidity(message ?? "");
              setSelectionError(message);
              setPreview(file && !message ? URL.createObjectURL(file) : null);
            }}
          />
        </label>
        <p id="product-image-hint" className="mt-2 text-[11px] font-semibold leading-5 text-muted">
          เลือกเฉพาะรูปสินค้า JPG, PNG หรือ WebP ขนาดไม่เกิน 5 MB ระบบจะอัปโหลดเมื่อบันทึกสินค้า
        </p>
        <ProductFieldError name="imageFile" error={error} />
        {preview ? <Image src={preview} unoptimized width={160} height={120} className="mt-2 max-h-32 w-auto object-contain" alt="ตัวอย่างรูปสินค้า" /> : null}
        {preview || selectionError ? (
          <button type="button" className="mt-2 text-xs font-bold text-primary" onClick={() => {
            if (inputRef.current) {
              inputRef.current.value = "";
              inputRef.current.setCustomValidity("");
            }
            setPreview(null);
            setSelectionError(null);
          }}>ล้างไฟล์ที่เลือก</button>
        ) : null}
      </div>
      <details open={field.error ? true : undefined}>
        <summary className="cursor-pointer text-xs font-bold text-muted">ใช้ลิงก์รูปภาพที่อัปโหลดไว้แล้ว</summary>
        <TextField
          {...field}
          label="ลิงก์รูปภาพที่อัปโหลดไว้แล้ว"
          placeholder="/images/products/example.png หรือ https://cdn.example.com/product.png"
          hint="ใช้เฉพาะรูปสินค้า กรุณาอย่าใส่ข้อมูลผู้ป่วยหรือเอกสารส่วนตัว"
        />
      </details>
    </div>
  );
}

function TextField({
  error,
  hint,
  label,
  placeholder,
  required,
  type = "text",
  ...field
}: ProductFormField & {
  hint?: string;
  label: string;
  placeholder: string;
  required?: boolean;
  type?: "number" | "text";
}) {
  const describedBy = [hint && `${field.name}-hint`, error && `${field.name}-error`].filter(Boolean).join(" ");
  return (
    <label>
      <span className="block text-[13px] font-bold text-muted">{label}</span>
      <input
        className="mt-1 h-10 w-full rounded-[8px] border border-border bg-white px-3 text-sm font-bold text-text outline-none transition focus:border-primary"
        {...field}
        aria-describedby={describedBy || undefined}
        aria-invalid={error ? true : undefined}
        min={type === "number" ? 0 : undefined}
        placeholder={placeholder}
        required={required}
        step={type === "number" ? "0.01" : undefined}
        type={type}
      />
      {hint ? (
        <span id={`${field.name}-hint`} className="mt-1 block text-[11px] font-semibold leading-5 text-muted">
          {hint}
        </span>
      ) : null}
      <ProductFieldError name={field.name} error={error} />
    </label>
  );
}

function SubmitButton({ label, pending }: { label: string; pending: boolean }) {
  return (
    <button
      type="submit"
      className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-[8px] bg-primary px-4 text-sm font-bold text-white disabled:opacity-60"
      aria-label={label}
      disabled={pending}
    >
      <Save aria-hidden="true" className="size-4" strokeWidth={2.1} />
      <span>{pending ? "กำลังบันทึก…" : label}</span>
    </button>
  );
}

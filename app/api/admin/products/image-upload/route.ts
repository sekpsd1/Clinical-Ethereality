import { upsertProductAction } from "@/features/admin/products/actions";
import { hasActiveProductImageAdminSession } from "@/features/admin/products/image-access";
import { maxProductImageBytes } from "@/features/products/image-upload-policy";
import { getCurrentSession } from "@/lib/auth/session";

// Allow room for the product descriptions and multipart headers.
const maxRequestBytes = maxProductImageBytes + 128 * 1024;

function failure(message: string, status: number) {
  return Response.json({ status: "error", message }, { status });
}

export async function POST(request: Request) {
  // A cross-origin HTML form cannot set this header.
  if (request.headers.get("X-Product-Upload") !== "1") return failure("ไม่อนุญาตให้บันทึกสินค้า", 403);
  if (!await hasActiveProductImageAdminSession(await getCurrentSession())) {
    return failure("กรุณาเข้าสู่ระบบแอดมินอีกครั้งเพื่ออัปโหลดรูป", 403);
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!request.body || !contentType.toLowerCase().startsWith("multipart/form-data;")) {
    return failure("กรุณาเลือกไฟล์รูปสินค้าอีกครั้ง", 400);
  }
  const tooLarge = () => failure("รูปต้องมีขนาดไม่เกิน 5 MB", 413);
  if (Number(request.headers.get("content-length")) > maxRequestBytes) return tooLarge();
  let size = 0;
  const bounded = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > maxRequestBytes) throw new Error("Product upload too large");
      controller.enqueue(chunk);
    }
  }));
  let form: FormData;
  try {
    form = await new Response(bounded, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    return size > maxRequestBytes ? tooLarge() : failure("อ่านข้อมูลรูปสินค้าไม่ได้ กรุณาเลือกไฟล์อีกครั้ง", 400);
  }
  const image = form.get("imageFile");
  if (!(image instanceof File) || !image.size) return failure("กรุณาเลือกไฟล์รูปสินค้าอีกครั้ง", 400);
  const result = await upsertProductAction({ status: "idle", message: "" }, form);
  return Response.json(result, { status: result.status === "success" ? 200 : 400 });
}

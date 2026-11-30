export const productImageMimeTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export const maxProductImageBytes = 5 * 1024 * 1024;
export const productImageIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const productImageRoute = "/api/product-images/";

export function productImageHref(imageId: string) {
  return productImageRoute + imageId;
}

export function isManagedProductImage(src: string) {
  return src.startsWith(productImageRoute);
}

export function getProductImageSelectionError(file: Pick<File, "type" | "size">): string | null {
  if (!productImageMimeTypes.some(mime => mime === file.type)) return "รองรับเฉพาะรูป JPG, PNG หรือ WebP";
  if (!file.size || file.size > maxProductImageBytes) return "รูปต้องมีขนาดไม่เกิน 5 MB และไฟล์ต้องไม่ว่าง";
  return null;
}

import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, realpath, unlink } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { getAppEnv } from "@/lib/env/schema";
import { getProductImageSelectionError, productImageHref, productImageIdPattern } from "./image-upload-policy";

export class ProductImageError extends Error {}

function containsPath(parent: string, child: string) {
  const relative = path.relative(parent, child);
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`));
}

async function getDirectory(create: boolean) {
  const configured = getAppEnv().PRODUCT_IMAGE_UPLOAD_DIR?.trim();
  const isProduction = process.env.NODE_ENV === "production";
  const applicationRoot = process.env.__CE_PLESK_APPLICATION_ROOT ?? process.cwd();
  const directory = configured ?? path.join(applicationRoot, ".local-uploads", "product-images");

  if (!path.isAbsolute(directory) || (isProduction && !configured)) {
    throw new ProductImageError("ยังไม่ได้ตั้งค่าพื้นที่เก็บรูปสินค้า");
  }

  const appRoot = isProduction ? await realpath(applicationRoot) : null;
  function checkLocation(candidate: string) {
    if (appRoot && (containsPath(appRoot, candidate) || containsPath(candidate, appRoot))) {
      throw new ProductImageError("พื้นที่เก็บรูปสินค้าต้องอยู่นอกโฟลเดอร์ของแอป");
    }
  }

  checkLocation(path.resolve(directory));
  if (create) await mkdir(directory, { recursive: true, mode: 0o700 });
  const resolved = await realpath(directory);
  checkLocation(resolved);
  return resolved;
}

async function processProductImage(file: File) {
  const error = getProductImageSelectionError(file);
  if (error) throw new ProductImageError(error);
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), { failOn: "warning", limitInputPixels: 40_000_000 });
    const { format, pages } = await image.metadata();
    if (!format || !["jpeg", "png", "webp"].includes(format) || (pages ?? 1) !== 1) {
      throw new Error("Unsupported product image");
    }
    return await image.autoOrient().resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 }).toBuffer();
  } catch {
    throw new ProductImageError("ไฟล์นี้ไม่ใช่รูป JPG, PNG หรือ WebP ที่เปิดได้");
  }
}

export async function prepareProductImage(file: File) {
  const bytes = await processProductImage(file);
  const id = randomUUID();
  const filePath = path.join(await getDirectory(true), `${id}.webp`);
  const handle = await open(filePath, "wx", 0o600);
  const cleanup = () => unlink(filePath).catch(() => undefined);
  try {
    try {
      await handle.writeFile(bytes);
    } finally {
      await handle.close();
    }
  } catch (error) {
    await cleanup();
    throw error;
  }
  return { url: productImageHref(id), cleanup };
}

export async function readProductImage(id: string) {
  if (!productImageIdPattern.test(id)) throw new Error("Product image unavailable");
  return readFile(path.join(await getDirectory(false), `${id}.webp`));
}

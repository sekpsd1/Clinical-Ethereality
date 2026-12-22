"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { CART_COOKIE_NAME, parseCartCookie, serializeCartCookie } from "@/features/cart/cookies";
import { prisma } from "@/lib/db/prisma";
import type { CartCookieItem } from "@/features/cart/cookies";
import { cartMutationSchema } from "@/features/cart/schema";

function formDataToObject(formData: FormData) {
  return {
    slug: formData.get("slug"),
    quantity: formData.get("quantity") ?? 1
  };
}

async function activeItems(items: CartCookieItem[]) {
  if (!items.length) return [];
  const products = await prisma.product.findMany({
    where: { slug: { in: items.map(({ slug }) => slug) }, status: "active" },
    select: { slug: true }
  });
  const active = new Set(products.map(({ slug }) => slug));
  return items.filter(({ slug }) => active.has(slug));
}

async function writeCart(items: CartCookieItem[]) {
  const cookieStore = await cookies();
  if (!items.length) {
    cookieStore.delete(CART_COOKIE_NAME);
    return;
  }

  cookieStore.set(CART_COOKIE_NAME, serializeCartCookie(items), {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 14,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production"
  });
}

function revalidateCartPaths() {
  revalidatePath("/store");
  revalidatePath("/store/cart");
  revalidatePath("/store/checkout");
}

// Read the latest cookie and catalog instead of accepting a list to delete from the client.
export async function reconcileCartAction(): Promise<void> {
  const items = parseCartCookie(await cookies());
  const active = await activeItems(items);
  if (active.length !== items.length) await writeCart(active);
  revalidateCartPaths();
}

export async function addToCartAction(formData: FormData): Promise<void> {
  const parsed = cartMutationSchema.safeParse(formDataToObject(formData));

  if (!parsed.success) {
    redirect("/store/cart?cart=invalid");
  }

  const cookieStore = await cookies();
  const cartItems = parseCartCookie(cookieStore);
  const current = cartItems.find((item) => item.slug === parsed.data.slug);

  if (current) {
    current.quantity = Math.min(current.quantity + parsed.data.quantity, 10);
  } else {
    cartItems.push({
      slug: parsed.data.slug,
      quantity: parsed.data.quantity
    });
  }

  const active = await activeItems(cartItems.filter((item) => item.quantity > 0));
  await writeCart(active);
  revalidateCartPaths();
  const added = active.slice(0, 10).some((item) => item.slug === parsed.data.slug);
  redirect(added ? "/store/cart?cart=added" : "/store/cart?cart=invalid");
}

export async function updateCartItemAction(formData: FormData): Promise<void> {
  const parsed = cartMutationSchema.safeParse(formDataToObject(formData));

  if (!parsed.success) {
    redirect("/store/cart?cart=invalid");
  }

  const cookieStore = await cookies();
  const cartItems = parseCartCookie(cookieStore)
    .map((item) => (item.slug === parsed.data.slug ? { ...item, quantity: parsed.data.quantity } : item))
    .filter((item) => item.quantity > 0);

  await writeCart(await activeItems(cartItems));
  revalidateCartPaths();
  redirect("/store/cart?cart=updated");
}

export async function clearCartAction(): Promise<void> {
  const cookieStore = await cookies();

  cookieStore.delete(CART_COOKIE_NAME);
  revalidateCartPaths();
  redirect("/store/cart?cart=cleared");
}

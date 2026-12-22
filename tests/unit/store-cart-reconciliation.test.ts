import { Prisma } from "@prisma/client";
import { getCustomerCart } from "@/features/cart/queries";
import { getStoreCheckoutBlockReason } from "@/features/products/checkout/safety";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addToCartAction, reconcileCartAction, updateCartItemAction } from "@/features/cart/actions";
import { CART_COOKIE_NAME, parseCartCookie, serializeCartCookie } from "@/features/cart/cookies";

const mocks = vi.hoisted(() => ({
  products: vi.fn(),
  cookie: { get: vi.fn(), set: vi.fn(), delete: vi.fn() }
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_noStore: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(path); } }));
vi.mock("next/headers", () => ({ cookies: async () => mocks.cookie }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { product: { findMany: mocks.products } } }));

const active = { slug: "liquid-based", quantity: 2 };
const stale = { slug: "uat-slipok-1-not-for-sale", quantity: 1 };

function resetCart(items: typeof active[]) {
  let value = serializeCartCookie(items);
  mocks.cookie.get.mockImplementation(() => ({ value }));
  mocks.cookie.set.mockImplementation((_name, next) => { value = next; });
  mocks.cookie.delete.mockImplementation(() => { value = ""; });
}

describe("store cart reconciliation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetCart([stale, active]);
    mocks.products.mockResolvedValue([{ slug: active.slug }]);
  });

  it("persists only active lines, keeps quantities and does not rewrite on replay", async () => {
    await reconcileCartAction();
    expect(mocks.products).toHaveBeenCalledWith({
      where: { slug: { in: [stale.slug, active.slug] }, status: "active" },
      select: { slug: true }
    });
    expect(parseCartCookie(mocks.cookie)).toEqual([active]);
    await reconcileCartAction();
    expect(mocks.cookie.set).toHaveBeenCalledTimes(1);
    expect(mocks.cookie.delete).not.toHaveBeenCalled();
  });

  it("restores checkout for two 350-baht items without a manual clear", async () => {
    mocks.products.mockResolvedValue([{
      slug: active.slug,
      name: "Active product",
      price: new Prisma.Decimal(350),
      requiresPrescription: false,
      inventory: { quantity: 500, reservedQuantity: 0 }
    }]);
    expect(getStoreCheckoutBlockReason(await getCustomerCart())).toBe("stale");
    await reconcileCartAction();
    const cart = await getCustomerCart();
    expect(cart).toMatchObject({ itemCount: 2, subtotalAmount: 700, staleItems: [] });
    expect(getStoreCheckoutBlockReason(cart, { paymentAvailable: true })).toBeNull();
  });

  it("expires an all-stale cart and leaves an empty cart untouched", async () => {
    mocks.products.mockResolvedValue([]);
    await reconcileCartAction();
    await reconcileCartAction();
    expect(mocks.cookie.delete).toHaveBeenCalledWith(CART_COOKIE_NAME);
    expect(mocks.cookie.delete).toHaveBeenCalledTimes(1);
    expect(parseCartCookie(mocks.cookie)).toEqual([]);
  });

  it("never mistakes a catalog failure for deleted products", async () => {
    mocks.products.mockRejectedValue(new Error("offline"));
    await expect(reconcileCartAction()).rejects.toThrow("offline");
    expect(parseCartCookie(mocks.cookie)).toEqual([stale, active]);
  });

  it("keeps a product reactivated since the page was rendered", async () => {
    mocks.products.mockResolvedValue([active, stale]);
    await reconcileCartAction();
    expect(mocks.cookie.set).not.toHaveBeenCalled();
    expect(parseCartCookie(mocks.cookie)).toEqual([stale, active]);
  });

  it("prunes before applying the ten-line cookie cap", async () => {
    const nine = Array.from({ length: 9 }, (_, i) => ({ slug: "item-" + i, quantity: 1 }));
    resetCart([stale, ...nine]);
    mocks.products.mockResolvedValue([...nine, active]);
    const form = new FormData();
    form.set("slug", active.slug);
    form.set("quantity", "2");
    await expect(addToCartAction(form)).rejects.toThrow("cart=added");
    expect(parseCartCookie(mocks.cookie)).toEqual([...nine, active]);
  });

  it("keeps a quantity edit while removing a stale line", async () => {
    const form = new FormData();
    form.set("slug", active.slug);
    form.set("quantity", "3");
    await expect(updateCartItemAction(form)).rejects.toThrow("cart=updated");
    expect(parseCartCookie(mocks.cookie)).toEqual([{ ...active, quantity: 3 }]);
  });
});

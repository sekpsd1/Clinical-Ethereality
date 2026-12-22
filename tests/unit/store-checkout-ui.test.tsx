import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CustomerCart } from "@/features/cart/CustomerCart";
import { StoreCheckout } from "@/features/products/StoreCheckout";
import type { CartData } from "@/features/cart/types";

const checkoutRequestId = "f75c16fe-0f6a-4ce8-8a1a-2048fb1272da";

function renderCheckout(cart: CartData, paymentAvailable = true): string {
  return renderToStaticMarkup(
    createElement(StoreCheckout, {
      cart,
      checkoutRequestId,
      paymentAvailable
    })
  );
}

describe("store checkout UI safety", () => {
  it("renders only real cart items and defers payment evidence until after order creation", () => {
    const html = renderCheckout({
      items: [
        {
          slug: "hpv-home-test-14",
          name: "HPV Home Test Kit",
          price: "1,200 บาท",
          quantity: 1,
          availableQuantity: 5,
          lineTotal: "1,200 บาท",
          requiresPrescription: false,
          media: "kit",
          stockLabel: "พร้อมจัดส่ง 5"
        }
      ],
      staleItems: [],
      itemCount: 1,
      subtotalAmount: 1200,
      subtotal: "1,200 บาท"
    });

    expect(html).toContain("HPV Home Test Kit");
    expect(html).toContain("สร้างคำสั่งซื้อ");
    expect(html).toContain(`value="${checkoutRequestId}"`);
    expect(html).not.toContain("Paracetamol 500mg");
    expect(html).not.toContain("Amoxicillin 500mg");
    expect(html).not.toContain("แนบหลักฐานการโอนเงิน");
    expect(html).not.toContain("123/45 หมู่บ้านอีธีเรียล");
  });

  it("does not render an order action or sample total for an empty cart", () => {
    const html = renderCheckout({
      items: [],
      staleItems: [],
      itemCount: 0,
      subtotalAmount: 0,
      subtotal: "0 บาท"
    });

    expect(html).toContain("ยังไม่มีสินค้าในตะกร้า");
    expect(html).not.toContain(`value="${checkoutRequestId}"`);
    expect(html).not.toContain("ยอดรวมสินค้า");
  });

  it("blocks order creation when PromptPay is not ready", () => {
    const html = renderCheckout(
      {
        items: [
          {
            slug: "hpv-home-test-14",
            name: "HPV Home Test Kit",
            price: "1,200 บาท",
            quantity: 1,
            availableQuantity: 5,
            lineTotal: "1,200 บาท",
            requiresPrescription: false,
            media: "kit",
            stockLabel: "พร้อมจัดส่ง 5"
          }
        ],
        staleItems: [],
        itemCount: 1,
        subtotalAmount: 1200,
        subtotal: "1,200 บาท"
      },
      false
    );

    expect(html).toContain("ระบบชำระเงินยังไม่พร้อม");
    expect(html).toContain("ยังไม่จองสต็อกหรือสร้างคำสั่งซื้อ");
    expect(html).not.toContain(`value="${checkoutRequestId}"`);
  });

  it("reconciles stale carts without showing slugs or asking customers to clear valid items", () => {
    const cart: CartData = {
      items: [],
      staleItems: [{ slug: "archived-product", quantity: 2 }],
      itemCount: 0,
      subtotalAmount: 0,
      subtotal: "0 บาท"
    };
    const checkoutHtml = renderCheckout(cart);
    const cartHtml = renderToStaticMarkup(createElement(CustomerCart, { data: cart }));

    for (const html of [checkoutHtml, cartHtml]) {
      expect(html).not.toContain("archived-product");
      expect(html).toContain("กำลังนำสินค้าที่ปิดขายออก");
      expect(html).not.toContain("ล้างตะกร้าและเริ่มใหม่");
    }
    expect(checkoutHtml).not.toContain(`value="${checkoutRequestId}"`);
    expect(cartHtml).not.toContain('href="/store/checkout"');
  });
});

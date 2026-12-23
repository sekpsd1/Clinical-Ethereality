import { expect, type Page, test } from "@playwright/test";

type DevRole = "customer" | "doctor" | "pharmacist" | "admin";

async function signInAs(page: Page, role: DevRole) {
  const response = await page.request.post("/api/auth/dev-session", {
    data: {
      role
    }
  });

  expect(response.ok()).toBe(true);
}

async function expectNoAppError(page: Page) {
  await expect(page.getByText("Application error", { exact: false })).toHaveCount(0);
  await expect(page.getByText("Unhandled Runtime Error", { exact: false })).toHaveCount(0);
}

async function expectCustomerFooter(page: Page, activeLabel?: "Consult" | "Store" | "Community" | "Profile") {
  const footerLabels = ["Consult", "Store", "Community", "Profile"] as const;
  const footer = page.getByRole("navigation", {
    name: "Primary"
  });

  await expect(footer).toBeVisible();

  for (const label of footerLabels) {
    await expect(footer.getByRole("link", { exact: true, name: label })).toBeVisible();
  }

  if (activeLabel) {
    await expect(footer.getByRole("link", { exact: true, name: activeLabel })).toHaveAttribute("aria-current", "page");
  } else {
    await expect(footer.locator('[aria-current="page"]')).toHaveCount(0);
  }
}

test.describe("customer mobile smoke", () => {
  test.beforeEach(async ({ page }) => {
    await signInAs(page, "customer");
  });

  const customerRoutes: Array<{
    path: string;
    activeLabel?: "Consult" | "Store" | "Community" | "Profile";
  }> = [
    { path: "/consult", activeLabel: "Consult" },
    { path: "/consult/payment", activeLabel: "Consult" },
    { path: "/consult/waiting-room", activeLabel: "Consult" },
    { path: "/consult/advice-log", activeLabel: "Consult" },
    { path: "/consult/prescriptions", activeLabel: "Consult" },
    { path: "/store", activeLabel: "Store" },
    { path: "/store/paracetamol-500mg", activeLabel: "Store" },
    { path: "/store/cart", activeLabel: "Store" },
    { path: "/store/checkout", activeLabel: "Store" },
    { path: "/store/orders", activeLabel: "Store" },
    { path: "/store/orders/preview", activeLabel: "Store" },
    { path: "/community", activeLabel: "Community" },
    { path: "/community/vitamin-c-tips", activeLabel: "Community" },
    { path: "/community/create", activeLabel: "Community" },
    { path: "/community/search", activeLabel: "Community" },
    { path: "/notifications" },
    { path: "/profile", activeLabel: "Profile" },
    { path: "/profile/saved-articles", activeLabel: "Community" },
    { path: "/profile/shipping-addresses", activeLabel: "Profile" },
    { path: "/profile/settings", activeLabel: "Profile" },
    { path: "/profile/settings?section=account", activeLabel: "Profile" },
    { path: "/profile/rewards", activeLabel: "Profile" }
  ];

  for (const route of customerRoutes) {
    test(`${route.path} loads with the shared mobile shell`, async ({ page }) => {
      const response = await page.goto(route.path);

      expect(response?.ok()).toBe(true);
      await expectNoAppError(page);
      await expectCustomerFooter(page, route.activeLabel);
    });
  }

  test("customer can open the contact details editor", async ({ page }) => {
    await page.goto("/profile/settings?section=account");

    await page.getByRole("button", { name: "แก้ไขข้อมูลติดต่อ" }).click();
    await expect(page.getByLabel("อีเมล")).toBeVisible();
    await expect(page.getByLabel("เบอร์โทรศัพท์")).toBeVisible();

    await page.getByRole("button", { name: "ยกเลิก" }).click();
    await expect(page.getByRole("button", { name: "แก้ไขข้อมูลติดต่อ" })).toBeVisible();
  });

  test("community create form requires privacy acknowledgement and exposes owner-safe fields", async ({ page }) => {
    await page.goto("/community/create");

    await expect(page.getByRole("textbox", { name: "หัวข้อกระทู้" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "เนื้อหากระทู้" })).toBeVisible();
    await expect(page.locator('input[type="file"][name="coverImage"]')).toHaveAttribute(
      "accept",
      "image/jpeg,image/png,image/webp"
    );
    await expect(page.getByText("ระบบจะย่อไม่เกิน 1600px", { exact: false })).toBeVisible();
    await expect(page.getByText("ยืนยันว่าโพสต์นี้ไม่มีชื่อผู้ป่วย", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "โพสต์", exact: true })).toBeVisible();
  });

  test("community search controls use URL-backed query and category filters", async ({ page }) => {
    await page.goto("/community/search?q=วิตามิน");

    await expect(page.getByRole("searchbox", { name: "Search community" })).toHaveValue("วิตามิน");
    await expect(page.getByRole("link", { name: "Clear search" })).toHaveAttribute("href", "/community/search");
    await expect(page.getByRole("link", { name: "การดูแลผิว" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "โรคทั่วไป" })).toHaveAttribute(
      "href",
      /q=.*category=/
    );
  });

  test("customer dev session resolves a database-backed customer", async ({ page }) => {
    const response = await page.request.get("/api/auth/session");
    const body = (await response.json()) as {
      ok: boolean;
      session?: {
        userId?: string;
        role?: string;
      };
    };

    expect(response.ok()).toBe(true);
    expect(body.ok).toBe(true);
    expect(body.session?.role).toBe("customer");
    expect(body.session?.userId).not.toMatch(/^dev:/);
  });

  test("/consult/assessment loads as a focused assessment intro", async ({ page }) => {
    await page.goto("/consult/assessment?retake=1");

    await expectNoAppError(page);
    await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "แบบประเมิน Aura Health" })).toBeVisible();
    await expect(page.getByRole("checkbox")).toBeVisible();
    await expect(page.getByRole("button", { name: /ยินยอมและแจ้งอาการ/ })).toBeVisible();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /ยินยอมและแจ้งอาการ/ }).click();
    await expect(page).toHaveURL(/\/consult\/assessment\/symptoms$/);
  });

  test("/consult/assessment/symptoms enables the next action after selecting a symptom", async ({ page }) => {
    await page.goto("/consult/assessment/symptoms");

    await expectNoAppError(page);
    await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "อาการเบื้องต้นที่คุณรู้สึกตอนนี้คืออะไร?" })).toBeVisible();
    await expect(page.getByRole("button", { name: /ถัดไป$/ })).toBeDisabled();
    await page.getByRole("radio", { name: /มีตุ่ม ผื่น หรือแผล/ }).click();
    await expect(page.getByRole("radio", { name: /มีตุ่ม ผื่น หรือแผล/ })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("link", { name: /ถัดไป/ })).toHaveAttribute("href", "/consult/assessment/duration?symptom=rash_or_sore");
    await page.getByRole("link", { name: /ถัดไป/ }).click();
    await expect(page).toHaveURL(/\/consult\/assessment\/duration\?symptom=rash_or_sore$/);
  });

  test("/consult/assessment/symptoms requires and preserves an other-symptom detail", async ({ page }) => {
    await page.goto("/consult/assessment/symptoms");

    await page.getByRole("radio", { name: /อื่นๆ โปรดระบุ/ }).click();
    const detail = page.getByRole("textbox", { name: "ระบุอาการอื่นๆ" });
    await expect(detail).toBeVisible();
    await expect(page.getByRole("button", { name: "ถัดไป" })).toBeDisabled();

    await detail.fill("เจ็บท้องน้อย");
    const next = page.getByRole("link", { name: "ถัดไป" });
    await expect(next).toHaveAttribute("href", "/consult/assessment/duration?symptom=other");
    await next.click();
    await expect(page).toHaveURL(/\/consult\/assessment\/duration\?symptom=other$/);
    await expect(page.locator('input[name="symptomDetail"]')).toHaveValue("เจ็บท้องน้อย");

    await page.getByRole("link", { name: "กลับไปหน้าอาการเบื้องต้น" }).click();
    await expect(page).toHaveURL(/\/consult\/assessment\/symptoms\?symptom=other$/);
    await expect(page.getByRole("textbox", { name: "ระบุอาการอื่นๆ" })).toHaveValue("เจ็บท้องน้อย");
  });

  test("/consult/assessment/duration enables the next action after selecting a duration", async ({ page }) => {
    await page.goto("/consult/assessment/duration?symptom=rash_or_sore");

    await expectNoAppError(page);
    await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "คุณมีอาการเหล่านี้มานานแค่ไหนแล้ว?" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^ถัดไป$/ })).toBeDisabled();
    await page.getByRole("radio", { name: /น้อยกว่า 24 ชม./ }).click();
    await expect(page.getByRole("radio", { name: /น้อยกว่า 24 ชม./ })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("button", { name: /^ถัดไป$/ })).toBeEnabled();
    await page.getByRole("button", { name: /^ถัดไป$/ }).click();
    await expect(page).toHaveURL(/\/consult\/assessment\/complete/);
  });

  test("/consult/assessment/duration redirects staff sessions to local role selection instead of throwing", async ({ page }) => {
    await signInAs(page, "doctor");
    await page.goto("/consult/assessment/duration?symptom=rash_or_sore");

    await expectNoAppError(page);
    await page.getByRole("radio", { name: /น้อยกว่า 24 ชม./ }).click();
    await page.getByRole("button", { name: /^ถัดไป$/ }).click();
    await expect(page).toHaveURL((url) => {
      return (
        url.pathname === "/auth/line" &&
        url.searchParams.get("next") === "/consult/assessment?retake=1" &&
        url.searchParams.get("forceRoleSelect") === "1"
      );
    });
    await expect(page.getByText("เลือกบทบาทลูกค้าเพื่อทดสอบหน้าลูกค้า")).toBeVisible();
    await expect(page.getByRole("button", { name: "Enter as customer" })).toBeVisible({ timeout: 10_000 });
  });

  test("/consult/assessment/complete shows recommendation and links to consult", async ({ page }) => {
    await page.goto("/consult/assessment/complete");

    await expectNoAppError(page);
    await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "ขอบคุณสำหรับข้อมูล" })).toBeVisible();
    await expect(page.getByText("นพ. วิทวัส สมใจ")).toHaveCount(0);
    await expect(page.getByText("พญ. ณิชา อัครวัฒน์")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /ดูรายชื่อแพทย์ที่แนะนำ/ })).toHaveAttribute("href", "/consult?recommended=assessment");
  });

  test("/consult/booking/somchai lets customers change the selected appointment slot", async ({ page }) => {
    await page.goto("/consult/booking/somchai");

    await expectNoAppError(page);
    await expect(page.getByTestId("booking-submit-bar")).not.toBeInViewport();
    await expect
      .poll(() =>
        page
          .locator("article img")
          .first()
          .evaluate((image) => {
            const doctorImage = image as HTMLImageElement;
            return doctorImage.complete && doctorImage.naturalWidth > 0;
          })
      )
      .toBe(true);
    const selectedAvailability = page.locator('input[name="availabilityId"]');
    const initialValue = await selectedAvailability.getAttribute("value");
    const selectableButtons = page.locator('[data-testid="booking-slot-button"]:not([disabled])');

    await expect(selectableButtons.first()).toHaveAttribute("aria-pressed", "true");
    await expect(selectedAvailability).not.toHaveAttribute("value", "");

    if ((await selectableButtons.count()) > 1) {
      await selectableButtons.nth(1).click();
      await expect(selectableButtons.nth(1)).toHaveAttribute("aria-pressed", "true");
      await expect(selectedAvailability).not.toHaveAttribute("value", initialValue ?? "");
    }
  });

  test("/profile can sign out and return to assessment retake login", async ({ page }) => {
    await page.goto("/profile");

    await expectNoAppError(page);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page.locator("main h1")).not.toHaveText("K. Ananya");
    await page.getByRole("button", { name: "ออกจากระบบ" }).click();
    await expect(page).toHaveURL(/\/auth\/line\?next=%2Fconsult%2Fassessment%3Fretake%3D1$/);
  });

  test("/consult/live hides the customer footer during video consultation", async ({ page }) => {
    await page.goto("/consult/live");

    await expectNoAppError(page);
    await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
    await expect(page.locator("header h1")).toBeVisible();
  });

  test("/store/orders clarifies local slip upload before cloud storage", async ({ page }) => {
    await page.goto("/store/orders");

    await expectNoAppError(page);
    if ((await page.getByText("Hosted slip image URL").count()) === 0) {
      await expect(page.locator("main article")).toHaveCount(0);
      await expect(page.locator('main a[href="/store"]').last()).toBeVisible();
      return;
    }
    await expect(page.getByText("ตรวจสอบสลิป PromptPay").first()).toBeVisible();
    await expect(page.getByText("อัปโหลดสลิปโอนเงิน").first()).toBeVisible();
    await expect(page.getByText("ไฟล์ที่เลือกยังไม่ถูกอัปโหลดขึ้น cloud", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("Hosted slip image URL").first()).toBeVisible();
  });
});

test.describe("local auth smoke", () => {
  test("shows local dev role entry buttons for all test roles", async ({ page }) => {
    await page.goto("/auth/line");

    await expectNoAppError(page);
    await expect(page.getByRole("button", { name: "Enter as customer" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Enter as admin" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Enter as doctor" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Enter as pharmacist" })).toBeVisible();
  });
});

test.describe("role route smoke", () => {
  test("admin dashboard is reachable with an admin dev session", async ({ page }) => {
    await signInAs(page, "admin");
    await page.goto("/admin");

    await expectNoAppError(page);
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.locator('nav a[href="/admin/users"]').last()).toBeVisible();
    await expect(page.locator('nav a[href="/admin/payments"]').last()).toBeVisible();
    await expect(page.locator('nav a[href="/admin/compliance"]').last()).toBeVisible();
  });

  test("admin dashboard uses desktop navigation at desktop width", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAs(page, "admin");
    await page.goto("/admin");

    await expectNoAppError(page);
    await expect(page.locator("aside")).toBeVisible();
    await expect(page.locator('aside a[href="/admin/users"]')).toBeVisible();
    await expect(page.locator("aside").getByRole("button", { name: "ออกจากระบบ" })).toBeVisible();
    await expect(page.locator('nav[aria-label="ผู้ดูแลระบบ"]')).toBeHidden();
  });

  test("admin user page exposes Admin-managed doctor onboarding and remaining invitation links", async ({ page }) => {
    await signInAs(page, "admin");
    await page.goto("/admin/users");

    await expectNoAppError(page);
    await expect(page.locator('a[href="/staff-invite/doctor"]')).toHaveCount(0);
    await expect(page.locator('a[href="/staff-invite/pharmacist"]')).toBeVisible();
    await expect(page.locator('a[href="/staff-invite/admin"]')).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "ค้นหาบัญชี LINE สำหรับแพทย์" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "ข้อมูลแพทย์ที่ผู้ดูแลระบบยืนยัน" }).first()).toBeVisible();
    await expect(page.getByRole("textbox", { name: "ชื่อ-นามสกุลจริง" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "บันทึกและอนุมัติแพทย์" }).first()).toBeVisible();
    await expect(page.getByText("เปลี่ยนสิทธิ์").first()).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
      .toBe(true);
  });

  test("doctor invite route explains the Admin-managed workflow without a self-service form", async ({ page }) => {
    await signInAs(page, "customer");
    await page.goto("/staff-invite/doctor");

    await expectNoAppError(page);
    await expect(page.getByRole("heading", { name: "ผู้ดูแลระบบเป็นผู้จัดการข้อมูล" })).toBeVisible();
    await expect(page.getByText("ไม่ต้องกรอกหรือยืนยันข้อมูลวิชาชีพในหน้านี้", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: "ส่งคำขอให้แอดมินตรวจ" })).toHaveCount(0);
  });

  test("pharmacist invite request collects the applicant name", async ({ page }) => {
    await signInAs(page, "customer");
    await page.goto("/staff-invite/pharmacist");

    await expectNoAppError(page);
    await expect(page.getByRole("heading", { name: "ขอสิทธิ์เภสัชกร" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "ชื่อ", exact: true })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "นามสกุล", exact: true })).toBeVisible();
    await expect(page.getByLabel("รูปโปรไฟล์ทางการ")).toBeHidden();
    await expect(page.getByLabel("เอกสารใบอนุญาต")).toBeHidden();
  });

  test("admin compliance readiness is reachable with an admin dev session", async ({ page }) => {
    await signInAs(page, "admin");
    await page.goto("/admin/compliance");

    await expectNoAppError(page);
    await expect(page).toHaveURL(/\/admin\/compliance$/);
    await expect(page.getByRole("heading", { name: "ตรวจความพร้อมด้านข้อกำหนด" })).toBeVisible();
    await expect(page.locator('nav a[href="/admin/compliance"]').last()).toHaveAttribute("aria-current", "page");
  });

  test("admin payment review page shows payment evidence clarity", async ({ page }) => {
    await signInAs(page, "admin");
    await page.goto("/admin/payments");

    await expectNoAppError(page);
    await expect(page).toHaveURL(/\/admin\/payments$/);
    await expect(page.getByRole("heading", { name: "คิวตรวจสอบการชำระเงิน" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "รายการชำระเงิน", exact: true })).toBeVisible();
    await expect(page.getByText("พร้อมใช้งาน", { exact: true }).first()).toBeVisible();
    await expect(
      page
        .getByText("ข้อมูล QR", { exact: true })
        .first()
        .or(page.getByRole("heading", { name: "ยังไม่มีรายการชำระเงิน" }))
    ).toBeVisible();
  });

  test("admin product form clarifies already-uploaded image links", async ({ page }) => {
    await signInAs(page, "admin");
    await page.goto("/admin/products");

    await expectNoAppError(page);
    await expect(page).toHaveURL(/\/admin\/products$/);
    await expect(page.getByText("ลิงก์รูปภาพที่อัปโหลดไว้แล้ว").first()).toBeVisible();
    await expect(page.getByText("เลือกไฟล์รูปสินค้า").first()).toBeVisible();
    await expect(page.getByText("ยังไม่ใช่ช่องอัปโหลดไฟล์จริง", { exact: false }).first()).toBeVisible();
  });

  test("doctor queue is reachable with a doctor dev session", async ({ page }) => {
    await signInAs(page, "doctor");
    await page.goto("/doctor/consultations");

    await expectNoAppError(page);
    await expect(page).toHaveURL(/\/doctor\/consultations$/);
    await expect(page.locator('nav a[href="/doctor/consultations"]')).toHaveAttribute("aria-current", "page");
    await expect(page.locator('nav a[href="/doctor/patients"]')).toBeVisible();
  });

  test("doctor dev session resolves an approved database-backed doctor", async ({ page }) => {
    await signInAs(page, "doctor");
    const response = await page.request.get("/api/auth/session");
    const body = (await response.json()) as {
      session?: {
        userId?: string;
        role?: string;
      };
    };

    expect(response.ok()).toBe(true);
    expect(body.session?.role).toBe("doctor");
    expect(body.session?.userId).not.toMatch(/^dev:/);
  });

  test("doctor patient and notification screens are reachable", async ({ page }) => {
    await signInAs(page, "doctor");
    await page.goto("/doctor/patients");
    await expectNoAppError(page);
    await expect(page.getByRole("heading", { name: "ผู้ป่วยที่ได้รับมอบหมาย" })).toBeVisible();

    await page.goto("/doctor/notifications");
    await expectNoAppError(page);
    await expect(page.getByRole("heading", { name: "การแจ้งเตือน" })).toBeVisible();
  });

  test("authenticated doctor live room does not expose demo consultation messages", async ({ page }) => {
    await signInAs(page, "doctor");
    await page.goto("/consult/live");
    await expectNoAppError(page);
    await expect(page.getByText("Dr. Aris Thorne")).toHaveCount(0);
    await expect(page.getByText("รู้สึกปวดศีรษะมา 2 วันแล้ว", { exact: false })).toHaveCount(0);
  });

  test("pharmacist prescription queue is reachable with a pharmacist dev session", async ({ page }) => {
    await signInAs(page, "pharmacist");
    await page.goto("/pharmacist/prescriptions");

    await expectNoAppError(page);
    await expect(page).toHaveURL(/\/pharmacist\/prescriptions$/);
    await expect(page.locator('nav a[href="/pharmacist/prescriptions"]')).toHaveAttribute("aria-current", "page");
    await expect(page.locator('nav a[href="/pharmacist/orders"]')).toBeVisible();
    await expect(page.getByText("ใช้สำหรับติดตามใบสั่งยาเท่านั้น", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: /ยืนยันใบสั่งยา|ปฏิเสธใบสั่งยา/ })).toHaveCount(0);
  });

  test("pharmacist order queue is read-only while Admin owns fulfillment", async ({ page }) => {
    await signInAs(page, "pharmacist");
    await page.goto("/pharmacist/orders");

    await expectNoAppError(page);
    await expect(page).toHaveURL(/\/pharmacist\/orders$/);
    await expect(page.getByRole("heading", { name: "สถานะการจัดยาและจัดส่ง" })).toBeVisible();
    await expect(page.getByText("แอดมินเป็นผู้จัดยา แพ็ก จัดส่ง", { exact: false })).toBeVisible();
    await expect(page.getByRole("button", { name: /เริ่มจัดเตรียมยา|จัดส่งแล้ว|ส่งสำเร็จ/ })).toHaveCount(0);
  });

  test("Admin order queue is the fulfillment control surface", async ({ page }) => {
    await signInAs(page, "admin");
    await page.goto("/admin/orders");

    await expectNoAppError(page);
    await expect(page).toHaveURL(/\/admin\/orders$/);
    await expect(page.getByRole("heading", { name: "คำสั่งซื้อและจัดส่ง" })).toBeVisible();
    await expect(page.getByText("เตรียมยา และอัปเดตสถานะจัดส่ง", { exact: false })).toBeVisible();
  });
});

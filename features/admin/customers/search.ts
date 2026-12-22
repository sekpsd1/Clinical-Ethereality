"use server";

import { z } from "zod";
import { requireAdminSession } from "@/lib/auth/guards";
import { prisma } from "@/lib/db/prisma";
import { formatCustomerReference } from "./reference";

export type CustomerSearchState = {
  matches: { id: string; name: string; reference: string }[];
  message: string;
};

const nameSchema = z.string().trim().min(2).max(80);

export async function searchCustomersAction(
  _previous: CustomerSearchState,
  form: FormData
): Promise<CustomerSearchState> {
  await requireAdminSession();
  const parsed = nameSchema.safeParse(form.get("name"));
  if (!parsed.success) {
    return { matches: [], message: "กรอกชื่อ LINE 2–80 ตัวอักษร" };
  }

  try {
    const rows = await prisma.user.findMany({
      where: {
        role: "customer",
        status: { in: ["active", "suspended", "archived"] },
        displayName: { contains: parsed.data.replace(/[\\%_]/g, "\\$&") }
      },
      select: { id: true, displayName: true, lineUserId: true },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: 21
    });
    return {
      matches: rows.slice(0, 20).map((row) => ({
        id: row.id,
        name: row.displayName ?? "ไม่ระบุชื่อ",
        reference: formatCustomerReference(row.lineUserId)
      })),
      message: rows.length > 20
        ? "แสดง 20 รายการแรก กรุณาพิมพ์ชื่อให้ละเอียดขึ้น"
        : rows.length ? "ตรวจชื่อและรหัสท้าย LINE ก่อนเปิดรายละเอียด" : "ไม่พบลูกค้า ลองตรวจชื่อ LINE อีกครั้ง"
    };
  } catch {
    return { matches: [], message: "ค้นหาไม่ได้ชั่วคราว กรุณาลองอีกครั้ง" };
  }
}

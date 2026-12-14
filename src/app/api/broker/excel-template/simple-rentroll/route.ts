import { NextResponse } from "next/server";
import { buildSimpleRentRollTemplateWorkbook } from "@/lib/rent-roll/ledger-floor-reconciler";

/**
 * GET /api/broker/excel-template/simple-rentroll
 * 중개인이 부담 없이 바로 채울 수 있는 6열 간편 렌트롤 엑셀 양식(.xlsx)을 반환한다.
 */
export async function GET() {
  const bytes = buildSimpleRentRollTemplateWorkbook();
  const body = Buffer.from(bytes);
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition":
        'attachment; filename="CREDEAL_simple_rentroll_template.xlsx"',
      "Cache-Control": "public, max-age=3600",
    },
  });
}

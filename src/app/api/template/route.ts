import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getSession } from "@/server/auth/session";

/** Serves an unmodified copy of the supplied Glowleaf input template (sample data only). */
export async function GET() {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const buf = await readFile(path.join(/* turbopackIgnore: true */ process.cwd(), "fixtures", "Glowleaf_Input_Template.xlsx"));
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="Glowleaf_Input_Template.xlsx"',
    },
  });
}

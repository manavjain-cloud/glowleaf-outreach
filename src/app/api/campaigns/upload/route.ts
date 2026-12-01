import { after, NextResponse } from "next/server";
import { getSession } from "@/server/auth/session";
import { getDeps } from "@/server/deps";
import { storeUpload } from "@/server/campaigns/service";
import { processDueJobs } from "@/server/workflow/processor";
import { MAX_UPLOAD_BYTES } from "@/server/workbook/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_UPLOAD_BYTES + 64 * 1024) return NextResponse.json({ error: "File is larger than 5 MB." }, { status: 413 });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected a multipart form upload." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file received." }, { status: 400 });
  if (!/\.xlsx$/i.test(file.name)) return NextResponse.json({ error: "Only .xlsx workbooks are accepted." }, { status: 415 });
  if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "File is larger than 5 MB." }, { status: 413 });
  try {
    const deps = await getDeps();
    const upload = await storeUpload(deps, { name: file.name, bytes: Buffer.from(await file.arrayBuffer()) }, session.email);
    after(() => processDueJobs(deps).catch((e) => console.error("[upload] processing", e)));
    return NextResponse.json({ uploadId: upload.id, status: upload.status, errors: upload.errors.length, warnings: upload.warnings.length });
  } catch (e) {
    console.error("[upload]", e);
    return NextResponse.json({ error: "The upload could not be saved. Nothing was sent." }, { status: 503 });
  }
}

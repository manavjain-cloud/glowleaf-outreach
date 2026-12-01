"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { FileSpreadsheet, Loader2, UploadCloud } from "lucide-react";
import { cn } from "@/lib/utils";

export function UploadDropzone() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setError(null);
    if (!/\.xlsx$/i.test(file.name)) return setError("Only .xlsx workbooks are accepted.");
    if (file.size > 5 * 1024 * 1024) return setError("File is larger than 5 MB.");
    setBusy(file.name);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/campaigns/upload", { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Upload failed");
      router.push(`/campaigns/new?upload=${j.uploadId}`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) upload(f); }}
        disabled={!!busy}
        className={cn(
          "group flex w-full flex-col items-center justify-center gap-4 rounded-[24px] border border-dashed px-6 py-14 text-center transition-all duration-200",
          drag ? "border-accent bg-accent/10" : "border-line-strong bg-surface/40 hover:border-accent/60 hover:bg-surface",
        )}
        data-testid="dropzone"
      >
        {busy ? <Loader2 className="h-10 w-10 animate-spin text-accent" /> : <UploadCloud className="h-10 w-10 text-accent transition-transform group-hover:-translate-y-1" />}
        <div>
          <div className="gl-heading text-lg">{busy ? `Validating ${busy}…` : "Drop the campaign workbook"}</div>
          <p className="mt-1.5 text-sm text-muted">.xlsx with the <b className="font-medium text-fg">Creators</b> and <b className="font-medium text-fg">Invitations</b> sheets · max 5 MB · nothing is sent until you launch</p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-xs font-bold uppercase tracking-[0.16em] text-muted">
          <FileSpreadsheet className="h-4 w-4" /> Choose file
        </span>
      </button>
      <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" data-testid="file-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
      {error && <p className="mt-3 text-sm text-danger" role="alert">{error}</p>}
    </div>
  );
}

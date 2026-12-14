import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, UploadCloud, X } from "lucide-react";
import { documents } from "../services/api";
const MAX_MB = 25; // set to the backend's limit (see services/document_storage.save_pdf)
export default function Upload({ close }: { close: () => void }) {
  const [files, setFiles] = useState<File[]>([]), [progress, setProgress] = useState<number | null>(null);
  const qc = useQueryClient();
  const add = (list: FileList | null) => {
    const all = Array.from(list ?? []);
    const ok = all.filter((f) => f.name.toLowerCase().endsWith(".pdf") && f.size <= MAX_MB * 1048576);
    if (ok.length < all.length) toast.error(`Only PDFs up to ${MAX_MB} MB can be added.`);
    setFiles((old) => [...old, ...ok]);
  };
  async function start() {
    const failed: File[] = [];
    for (const [i, f] of files.entries()) {
      setProgress(i / files.length);
      try {
        const doc = await documents.upload(f, (p) => setProgress((i + p) / files.length));
        await documents.ingest(doc.id).catch((e) => toast.error(`${f.name} uploaded but indexing didn't start: ${e.message}`));
      } catch (e) { failed.push(f); toast.error(`${f.name}: ${(e as Error).message}`); }
    }
    qc.invalidateQueries({ queryKey: ["documents"] });
    setProgress(null); setFiles(failed);
    if (!failed.length) { toast.success("Uploaded. Indexing status is in Documents."); close(); }
  }
  return (
    <div className="fixed inset-0 z-30 grid animate-rise place-items-center bg-navy-950/50 p-4" onClick={() => progress === null && close()}>
      <div role="dialog" aria-modal="true" aria-label="Upload PDFs" onClick={(e) => e.stopPropagation()} className="max-h-full w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-line bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between"><h2 className="font-semibold">Upload PDFs</h2><button className="btn !p-1.5" aria-label="Close" disabled={progress !== null} onClick={close}><X size={17} /></button></div>
        <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-line bg-canvas p-8 text-center transition focus-within:border-brand hover:border-brand/50"
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (progress === null) add(e.dataTransfer.files); }}>
          <UploadCloud className="text-brand" size={28} />
          <span className="text-sm font-medium">Drop PDFs here or browse</span>
          <span className="text-xs text-muted">PDF only, up to {MAX_MB} MB each</span>
          <input type="file" accept="application/pdf" multiple className="sr-only" disabled={progress !== null} onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        </label>
        {files.length > 0 && <ul className="space-y-1.5">{files.map((f, i) => (
          <li key={i} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm">
            <FileText size={16} className="shrink-0 text-red-600" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
            <span className="shrink-0 text-xs text-muted">{(f.size / 1048576).toFixed(1)} MB</span>
            <button className="text-muted hover:text-ink" aria-label={`Remove ${f.name}`} disabled={progress !== null} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={14} /></button>
          </li>))}</ul>}
        {progress !== null && <div role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-brand transition-[width]" style={{ width: `${progress * 100}%` }} /></div>}
        <div className="flex justify-end gap-2">
          <button className="btn" disabled={progress !== null} onClick={close}>Cancel</button>
          <button className="btn primary" disabled={!files.length || progress !== null} onClick={start}>{progress !== null ? "Uploading…" : `Upload${files.length ? ` ${files.length}` : ""}`}</button>
        </div>
      </div>
    </div>);
}

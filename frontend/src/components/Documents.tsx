import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, Clock, FileText, Loader2, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { documents } from "../services/api";
import type { Doc } from "../services/types";
const status: Record<string, { text: string; cls: string; icon: typeof Clock }> = {
  uploaded: { text: "Uploaded, not indexed", cls: "text-slate-600 bg-slate-100", icon: Clock },
  processing: { text: "Indexing", cls: "text-indigo-700 bg-indigo-50", icon: Loader2 },
  indexed: { text: "Indexed", cls: "text-emerald-700 bg-emerald-50", icon: CheckCircle2 },
  failed: { text: "Failed", cls: "text-red-700 bg-red-50", icon: AlertCircle },
};
function DocumentCard({ d, act }: { d: Doc; act: (p: Promise<unknown>) => void }) {
  const [confirm, setConfirm] = useState(false);
  const st = status[d.status] ?? { text: d.status, cls: "text-slate-600 bg-slate-100", icon: Clock }, Icon = st.icon;
  return (
    <li className="rounded-xl border border-line bg-white p-3 transition hover:shadow-sm">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-red-50 text-red-600"><FileText size={18} /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" title={d.original_filename}>{d.original_filename}</p>
          <p className="text-xs text-muted">{(d.file_size_bytes / 1048576).toFixed(1)} MB, {new Date(d.created_at).toLocaleDateString()}</p>
          <span className={`mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${st.cls}`}><Icon size={12} className={d.status === "processing" ? "animate-spin" : ""} />{st.text}</span>
        </div>
        <button className="btn !p-1.5 text-muted" aria-label={`Delete ${d.original_filename}`} onClick={() => setConfirm(true)}><Trash2 size={15} /></button>
      </div>
      {(d.status === "uploaded" || d.status === "failed") && <button className="btn mt-2 border border-line !py-1 text-xs" onClick={() => act(documents.ingest(d.id))}>{d.status === "failed" ? "Retry indexing" : "Start indexing"}</button>}
      {confirm && (
        <div className="mt-2 flex animate-rise items-center justify-between gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
          Delete this document?
          <span className="flex gap-1"><button className="btn !py-1 text-xs" onClick={() => setConfirm(false)}>Cancel</button><button className="btn !bg-red-600 !py-1 text-xs !text-white" onClick={() => act(documents.remove(d.id))}>Delete</button></span>
        </div>)}
    </li>);
}
export default function Documents({ open, close, onUpload }: { open: boolean; close: () => void; onUpload: () => void }) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["documents"] });
  const { data = [], error, isLoading } = useQuery({ queryKey: ["documents"], queryFn: documents.list, retry: false,
    refetchInterval: (q) => q.state.data?.some((d) => d.status === "processing") ? 2000 : false });
  const act = (p: Promise<unknown>) => p.then(refresh).catch((e: Error) => { toast.error(e.message); refresh(); });
  if (!open) return null;
  return (
    <aside aria-label="Documents" className="fixed inset-y-0 right-0 z-20 flex w-full max-w-sm animate-slide flex-col border-l border-line bg-canvas shadow-xl lg:static lg:w-80 lg:max-w-none lg:shadow-none">
      <div className="flex items-center justify-between border-b border-line bg-white px-4 py-3">
        <h2 className="font-semibold">Documents</h2>
        <div className="flex gap-1">
          <button className="btn primary !py-1.5" onClick={onUpload}><Upload size={15} /> Upload PDF</button>
          <button className="btn !p-2" aria-label="Close documents" onClick={close}><X size={17} /></button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        {isLoading && <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-200" />)}</div>}
        {error && <p role="alert" className="flex items-center gap-2 text-sm text-red-700"><AlertCircle size={15} />{error.message}</p>}
        {!isLoading && !error && !data.length && (
          <div className="mt-10 text-center">
            <span className="mx-auto mb-3 grid size-11 place-items-center rounded-xl bg-brand-soft text-brand"><FileText size={20} /></span>
            <p className="text-sm font-medium">No documents yet</p>
            <p className="mx-auto mt-1 max-w-56 text-sm text-muted">Upload a PDF, then wait for it to be indexed before asking questions.</p>
          </div>)}
        <ul className="space-y-2">{data.map((d) => <DocumentCard key={d.id} d={d} act={act} />)}</ul>
      </div>
    </aside>);
}

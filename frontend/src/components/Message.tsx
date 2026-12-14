import { useState } from "react";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { Check, Copy, FileText, Sparkles } from "lucide-react";
import type { Source } from "../services/types";
export const UserMessage = ({ content }: { content: string }) => (
  <div className="flex animate-rise justify-end">
    <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-brand-soft px-4 py-2.5 text-[15px]">{content}</div>
  </div>);
export const Thinking = () => (
  <div className="flex items-center gap-1 py-2 text-muted" role="status" aria-label="Thinking">
    {[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: `${i * 120}ms` }} />)}
  </div>);
function SourceReferences({ sources }: { sources: Source[] }) {
  const seen = new Set<string>();
  const list = sources.filter((s) => { const k = `${s.source}|${s.page}`; if (!s.source || seen.has(k)) return false; seen.add(k); return true; });
  if (!list.length) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-muted">Sources</span>
      {list.map((s) => <span key={`${s.source}|${s.page}`} className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-white px-2.5 py-1 text-xs"><FileText size={12} className="shrink-0 text-brand" /><span className="truncate">{s.source}{s.page != null && `, p. ${s.page}`}</span></span>)}
    </div>);
}
export function AssistantMessage({ content, sources, streaming }: { content: string; sources?: Source[]; streaming?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(content).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return (
    <article className="flex animate-rise gap-3">
      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-navy-900 text-white" aria-hidden><Sparkles size={14} /></span>
      <div className="min-w-0 flex-1">
        <div className={`md break-words ${streaming ? "streaming" : ""}`}><Markdown remarkPlugins={[gfm]}>{content}</Markdown></div>
        {sources && <SourceReferences sources={sources} />}
        {!streaming && <button className="btn mt-1 -ml-2 !px-2 !py-1 text-xs text-muted" onClick={copy} aria-label="Copy answer">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copied" : "Copy"}</button>}
      </div>
    </article>);
}

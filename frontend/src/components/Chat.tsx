import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle } from "lucide-react";
import { conversations, streamAnswer } from "../services/api";
import type { Source } from "../services/types";
import Welcome from "./Welcome";
import Composer from "./Composer";
import { AssistantMessage, Thinking, UserMessage } from "./Message";
type Pending = { id: string; q: string; a: string; sources: Source[]; error?: string };
export default function Chat({ id, onUpload }: { id?: string; onUpload: () => void }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const abort = useRef<AbortController>(), end = useRef<HTMLDivElement>(null);
  const navigate = useNavigate(), qc = useQueryClient();
  const history = useQuery({ queryKey: ["conversation", id], queryFn: () => conversations.get(id!), enabled: !!id && pending?.id !== id, retry: false });
  const live = pending && pending.id === (id ?? "") ? pending : null;
  useEffect(() => { end.current?.scrollIntoView(); }, [history.data, pending?.a]);
  useEffect(() => () => { abort.current?.abort(); }, []);
  async function send(q: string) {
    if (!q.trim() || busy) return;
    setBusy(true); setText("");
    abort.current = new AbortController();
    let cid = id ?? "";
    setPending({ id: cid, q, a: "", sources: [] });
    try {
      await streamAnswer({ question: q, conversation_id: id }, abort.current.signal, {
        meta: (m) => {
          cid = m.conversation_id;
          setPending((p) => p && { ...p, id: cid, sources: m.sources });
          if (cid !== id) { navigate(`/c/${cid}`); qc.invalidateQueries({ queryKey: ["conversations"] }); }
        },
        token: (t) => setPending((p) => p && { ...p, a: p.a + t }),
      });
      await qc.fetchQuery({ queryKey: ["conversation", cid], queryFn: () => conversations.get(cid), staleTime: 0 });
      qc.invalidateQueries({ queryKey: ["conversations"] });
      setPending(null);
    } catch (e) {
      const stopped = (e as Error).name === "AbortError";
      setPending((p) => p && { ...p, error: stopped ? "Generation stopped." : (e as Error).message });
      if (!cid) setText(q);
    } finally { setBusy(false); }
  }
  return (
    <>
      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-3xl space-y-6">
          {!id && !live && <Welcome onPick={setText} />}
          {history.isLoading && <div className="animate-pulse space-y-3">{[70, 90, 55].map((w) => <div key={w} className="h-4 rounded bg-slate-200" style={{ width: `${w}%` }} />)}</div>}
          {history.error && <p role="alert" className="flex items-center gap-2 text-sm text-red-700"><AlertCircle size={16} />{history.error.message}<button className="underline" onClick={() => history.refetch()}>Retry</button></p>}
          {history.data?.messages.map((m) => m.role === "user" ? <UserMessage key={m.id} content={m.content} /> : <AssistantMessage key={m.id} content={m.content} sources={m.sources} />)}
          {live && <>
            <UserMessage content={live.q} />
            {live.a ? <AssistantMessage content={live.a} sources={live.sources} streaming={busy} /> : busy && <Thinking />}
            {live.error && <p role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"><AlertCircle size={16} className="shrink-0" />{live.error}<button className="ml-auto underline" onClick={() => send(live.q)}>Retry</button></p>}
          </>}
          <div ref={end} />
        </div>
      </div>
      <Composer text={text} setText={setText} busy={busy} onSend={() => send(text)} onStop={() => abort.current?.abort()} onAttach={onUpload} />
    </>);
}

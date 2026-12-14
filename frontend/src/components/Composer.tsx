import { Plus, Send, Square } from "lucide-react";
type Props = { text: string; setText: (t: string) => void; busy: boolean; onSend: () => void; onStop: () => void; onAttach: () => void };
export default function Composer({ text, setText, busy, onSend, onStop, onAttach }: Props) {
  return (
    <div className="mx-auto w-full max-w-3xl px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1">
      <div className="flex items-end gap-1 rounded-2xl border border-line bg-white p-2 shadow-sm transition focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/10">
        <button className="btn !px-2.5 text-muted" aria-label="Upload PDFs" onClick={onAttach}><Plus size={19} /></button>
        <textarea className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-1 py-2 text-[15px] outline-none placeholder:text-slate-400 [field-sizing:content]" rows={1} aria-label="Question" placeholder="Ask a question about your PDFs" value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSend(); } }} />
        {busy ? <button className="btn primary !px-2.5" aria-label="Stop generating" onClick={onStop}><Square size={17} /></button>
          : <button className="btn primary !px-2.5" aria-label="Send" disabled={!text.trim()} onClick={onSend}><Send size={17} /></button>}
      </div>
      <p className="mt-1.5 hidden text-center text-xs text-muted sm:block">Enter to send, Shift+Enter for a new line</p>
    </div>);
}

import { FileSearch, FileText, ListChecks, Table2 } from "lucide-react";
const prompts = [
  { icon: FileText, title: "Summarize a document", text: "Summarize the key points of my documents" },
  { icon: ListChecks, title: "Find procedures", text: "What steps or procedures are described?" },
  { icon: Table2, title: "Extract figures", text: "List the important dates, names and figures" },
];
export default function Welcome({ onPick }: { onPick: (t: string) => void }) {
  return (
    <section className="animate-rise pt-[8vh] text-center sm:pt-[12vh]">
      <span className="mx-auto mb-5 grid size-12 place-items-center rounded-2xl bg-navy-900 text-white shadow-md"><FileSearch size={24} /></span>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">What do you want to know?</h1>
      <p className="mx-auto mt-2 max-w-md text-muted">DocInsight AI answers from your own PDFs and shows which document and page each answer came from.</p>
      <div className="-mx-4 mt-8 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
        {prompts.map(({ icon: Icon, title, text }) => (
          <button key={title} onClick={() => onPick(text)} className="group w-64 shrink-0 snap-start rounded-xl border border-line bg-white p-4 text-left transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md sm:w-auto">
            <span className="mb-3 grid size-8 place-items-center rounded-lg bg-brand-soft text-brand"><Icon size={16} /></span>
            <span className="block text-sm font-medium">{title}</span>
            <span className="mt-1 block text-sm text-muted">{text}</span>
          </button>))}
      </div>
    </section>);
}

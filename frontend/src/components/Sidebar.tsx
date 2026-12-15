import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSearch, LogOut, MessageSquare, MoreHorizontal, PanelLeft, Search, SquarePen, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { conversations } from "../services/api";
import type { Conversation, User } from "../services/types";
type Props = { user: User; onLogout: () => void; open: boolean; close: () => void; collapsed: boolean; toggle: () => void };
const row = "flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-slate-200 transition hover:bg-white/10 active:scale-[.98]";
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
function groups(list: Conversation[]) {
  const today = new Date().setHours(0, 0, 0, 0), out: [string, Conversation[]][] = [["Today", []], ["Yesterday", []], ["Previous 7 days", []], ["Earlier", []]];
  for (const c of list) { const t = new Date(c.updated_at).getTime(); out[t >= today ? 0 : t >= today - 864e5 ? 1 : t >= today - 7 * 864e5 ? 2 : 3][1].push(c); }
  return out.filter(([, items]) => items.length);
}
function Item({ c, active, hide, go, remove }: { c: Conversation; active: boolean; hide: string; go: () => void; remove: () => void }) {
  const [menu, setMenu] = useState(false), [confirm, setConfirm] = useState(false);
  const shut = () => { setMenu(false); setConfirm(false); };
  return (
    <div className={`group relative flex items-center rounded-lg transition ${active ? "bg-white/15" : "hover:bg-white/10"}`} onKeyDown={(e) => e.key === "Escape" && shut()}>
      <Link to={`/c/${c.id}`} onClick={go} title={c.title} aria-current={active ? "page" : undefined} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-slate-100">
        <MessageSquare size={16} className="shrink-0 opacity-70" /><span className={`truncate ${hide}`}>{c.title}</span></Link>
      <button className={`mr-1 rounded p-1 text-slate-300 opacity-0 transition hover:bg-white/10 focus-visible:opacity-100 group-hover:opacity-100 ${menu ? "opacity-100" : ""} ${hide}`} aria-label="Conversation actions" aria-expanded={menu} onClick={() => { setMenu(!menu); setConfirm(false); }}><MoreHorizontal size={16} /></button>
      {menu && (
        <div role="menu" className="absolute right-1 top-full z-30 mt-1 w-44 animate-rise rounded-xl border border-line bg-white p-1 text-sm text-ink shadow-lg">
          {confirm ? <>
            <p className="px-2 py-1 text-xs text-muted">Delete this conversation?</p>
            <button role="menuitem" className="btn w-full !justify-start !text-red-600 hover:!bg-red-50" onClick={() => { shut(); remove(); }}>Delete</button>
            <button role="menuitem" className="btn w-full !justify-start" onClick={shut}>Cancel</button></>
            : <button role="menuitem" className="btn w-full !justify-start !text-red-600 hover:!bg-red-50" onClick={() => setConfirm(true)}><Trash2 size={15} /> Delete</button>}
        </div>)}
    </div>);
}
export default function Sidebar({ user, onLogout, open, close, collapsed, toggle }: Props) {
  const [search, setSearch] = useState("");
  const { id } = useParams(), navigate = useNavigate(), qc = useQueryClient();
  const { data, error, isLoading } = useQuery({ queryKey: ["conversations"], queryFn: conversations.list, retry: false });
  const hide = collapsed ? "lg:hidden" : "";
  const list = (data ?? []).filter((c) => c.title.toLowerCase().includes(search.toLowerCase())).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const remove = (c: Conversation) => conversations.remove(c.id)
    .then(() => { if (c.id === id) navigate("/"); qc.invalidateQueries({ queryKey: ["conversations"] }); })
    .catch((e: Error) => toast.error(e.message));
  return (
    <aside aria-label="Sidebar" className={`fixed inset-y-0 left-0 z-20 flex w-72 flex-col bg-navy-950 p-3 text-white transition-[width,transform] duration-200 lg:static lg:translate-x-0 ${open ? "" : "-translate-x-full"} ${collapsed ? "lg:w-[68px]" : ""}`}>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5 px-1">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand"><FileSearch size={17} /></span>
          <strong className={`text-[15px] font-semibold tracking-tight ${hide}`}>DocInsightAI</strong>
        </div>
        <button className={`${row} hidden lg:flex ${collapsed ? "!absolute !left-[14px] !top-[60px] !p-1.5" : "!p-1.5"}`} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={toggle}><PanelLeft size={18} /></button>
      </div>
      <Link to="/" onClick={close} aria-label="New chat" className={`${row} mb-2 justify-center border border-white/15 bg-white/5 font-medium text-white ${collapsed ? "lg:mt-10" : ""}`}><SquarePen size={17} /><span className={hide}>New chat</span></Link>
      <div className={`relative mb-2 ${hide}`}>
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="w-full rounded-lg border border-white/10 bg-white/5 py-2 pl-9 pr-3 text-sm text-white outline-none placeholder:text-slate-400 focus:border-brand" aria-label="Search conversations" placeholder="Search conversations" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <nav aria-label="Conversations" className="-mx-1 flex-1 overflow-y-auto px-1">
        {isLoading && <div className={`space-y-2 ${hide}`}>{[0, 1, 2, 3].map((i) => <div key={i} className="h-9 animate-pulse rounded-lg bg-white/10" />)}</div>}
        {error && <p className={`px-2 text-sm text-red-300 ${hide}`}>{error.message}</p>}
        {!isLoading && !error && !list.length && <p className={`px-2 text-sm text-slate-400 ${hide}`}>{search ? "No conversations match your search." : "No conversations yet. Ask your first question to start one."}</p>}
        {groups(list).map(([label, items]) => (
          <div key={label} className="mb-3">
            <p className={`px-2.5 pb-1 text-xs font-medium text-slate-400 ${hide}`}>{label}</p>
            {items.map((c) => <Item key={c.id} c={c} active={c.id === id} hide={hide} go={close} remove={() => remove(c)} />)}
          </div>))}
      </nav>
      <div className="mt-2 flex items-center gap-2.5 border-t border-white/10 pt-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-navy-800 text-xs font-semibold" aria-hidden>{initials(user.full_name)}</span>
        <div className={`min-w-0 flex-1 ${hide}`}><p className="truncate text-sm font-medium">{user.full_name}</p><p className="truncate text-xs text-slate-400">{user.email}</p></div>
        <button className={`${row} !p-2 ${hide}`} onClick={onLogout} aria-label="Log out"><LogOut size={17} /></button>
      </div>
      {collapsed && <button className={`${row} mt-2 hidden justify-center lg:flex`} onClick={onLogout} aria-label="Log out"><LogOut size={17} /></button>}
    </aside>);
}

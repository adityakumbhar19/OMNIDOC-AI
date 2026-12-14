import { useState } from "react";
import { useParams } from "react-router-dom";
import { Menu, FileText } from "lucide-react";
import Sidebar from "../components/Sidebar";
import Chat from "../components/Chat";
import Upload from "../components/Upload";
import Documents from "../components/Documents";
import type { User } from "../services/types";
export default function ChatPage({ user, onLogout }: { user: User; onLogout: () => void }) {
  const { id } = useParams();
  const [menu, setMenu] = useState(false), [panel, setPanel] = useState(false), [collapsed, setCollapsed] = useState(false), [upload, setUpload] = useState(false);
  return (
    <div className="flex h-dvh overflow-hidden">
      {(menu || panel) && <div className="fixed inset-0 z-10 animate-rise bg-navy-950/40 lg:hidden" onClick={() => { setMenu(false); setPanel(false); }} />}
      <Sidebar user={user} onLogout={onLogout} open={menu} close={() => setMenu(false)} collapsed={collapsed} toggle={() => setCollapsed(!collapsed)} />
      <main className="flex min-w-0 flex-1 flex-col bg-canvas">
        <header className="flex h-12 items-center justify-between border-b border-line bg-white px-2">
          <button className="btn lg:invisible" aria-label="Open menu" onClick={() => setMenu(true)}><Menu size={18} /></button>
          <button className="btn border border-line" aria-expanded={panel} onClick={() => setPanel(!panel)}><FileText size={18} /> Documents</button>
        </header>
        <Chat id={id} onUpload={() => setUpload(true)} />
      </main>
      <Documents open={panel} close={() => setPanel(false)} onUpload={() => setUpload(true)} />
      {upload && <Upload close={() => setUpload(false)} />}
    </div>);
}

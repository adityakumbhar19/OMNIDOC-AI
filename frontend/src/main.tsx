import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import AuthPage from "./pages/AuthPage";
import ChatPage from "./pages/ChatPage";
import { getToken, setToken } from "./services/apiClient";
import { auth } from "./services/api";
import type { User } from "./services/types";
import "./index.css";
const client = new QueryClient();
const PREVIEW = import.meta.env.DEV && import.meta.env.VITE_PREVIEW_UI === "true";
const previewUser: User = {
  id: "preview", name: "Preview User", email: "preview@example.com",
  is_active: true, created_at: new Date().toISOString(),
};
function App() {
  const [user, setUser] = useState<User | null>();
  const clear = () => { setToken(""); client.clear(); setUser(null); };
  useEffect(() => {
    if (PREVIEW) { setUser(previewUser); return; }   // <-- add this line
    if (getToken()) auth.me().then(setUser).catch(() => { setToken(""); setUser(null); });
    else setUser(null);
    if (getToken()) auth.me().then(setUser).catch(() => { setToken(""); setUser(null); });
    else setUser(null);
    window.addEventListener("signed-out", clear);
    return () => window.removeEventListener("signed-out", clear);
  }, []);
  if (user === undefined) return <p className="p-8">Loading…</p>;
  const logout = clear; // the backend has no logout endpoint; the token is only discarded here
  const chat = user ? <ChatPage user={user} onLogout={logout} /> : <Navigate to="/login" replace />;
  const authRoute = (register: boolean) => user ? <Navigate to="/" replace /> : <AuthPage key={String(register)} register={register} onLogin={setUser} />;
  return (
    <Routes>
      <Route path="/login" element={authRoute(false)} />
      <Route path="/register" element={authRoute(true)} />
      <Route path="/" element={chat} />
      <Route path="/c/:id" element={chat} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}><BrowserRouter><App /><Toaster richColors /></BrowserRouter></QueryClientProvider>);

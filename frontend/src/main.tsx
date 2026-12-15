import { Component, ReactNode, useEffect, useState } from "react";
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

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    return this.state.error
      ? <pre style={{ padding: 24, whiteSpace: "pre-wrap", color: "#b91c1c" }}>{this.state.error.stack}</pre>
      : this.props.children;
  }
}

const client = new QueryClient();

function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    const clear = () => { setToken(""); client.clear(); setUser(null); };
    window.addEventListener("signed-out", clear);

    if (getToken()) {
      auth.me()
        .then(setUser)
        .catch(() => { setToken(""); setUser(null); });
    } else {
      setUser(null);
    }
    return () => window.removeEventListener("signed-out", clear);
  }, []); // <-- must stay empty: runs once on page load

  const logout = () => { setToken(""); client.clear(); setUser(null); };

  if (user === undefined) return <p className="p-8">Loading…</p>;

  const chat = user ? <ChatPage user={user} onLogout={logout} /> : <Navigate to="/login" replace />;
  const authRoute = (register: boolean) =>
    user ? <Navigate to="/" replace /> : <AuthPage key={String(register)} register={register} onLogin={setUser} />;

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

// createRoot(document.getElementById("root")!).render(
//   <QueryClientProvider client={client}>
//     <BrowserRouter>
//       <App />
//       <Toaster richColors />
//     </BrowserRouter>
//   </QueryClientProvider>
// );

createRoot(document.getElementById("root")!).render(
  <Boundary>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <App />
        <Toaster richColors />
      </BrowserRouter>
    </QueryClientProvider>
  </Boundary>
);
import { json, url, request, getToken, failure } from "./apiClient";
import type { ChatRequest, Conversation, ConversationDetail, Doc, Source, User } from "./types";
export const auth = {
  register: (name: string, email: string, password: string) => json<User>(url("register"), "POST", { name, email, password }),
  login: (email: string, password: string) => request(url("login"), { method: "POST", body: new URLSearchParams({ username: email, password }) })
    .then((r) => r.json() as Promise<{ access_token: string }>),
  me: () => json<User>(url("me")),
};
export const documents = {
  list: () => json<{ documents: Doc[] }>(url("documents")).then((d) => d.documents),
  remove: (id: string) => json<void>(url("document", id), "DELETE"),
  ingest: (id: string) => json<void>(url("ingest", id), "POST"),
  upload: (file: File, onProgress: (n: number) => void) =>
    new Promise<Doc>((resolve, reject) => {
      const x = new XMLHttpRequest(), form = new FormData();
      form.append("file", file); // no manual Content-Type: the browser sets the boundary
      x.open("POST", url("upload"));
      x.setRequestHeader("Authorization", `Bearer ${getToken()}`);
      x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      x.onload = () => {
        let body: any = null; try { body = JSON.parse(x.responseText); } catch { /* not JSON */ }
        if (x.status === 401) window.dispatchEvent(new Event("signed-out"));
        x.status < 300 ? resolve(body) : reject(new Error(failure(x.status, body)));
      };
      x.onerror = () => reject(new Error("Network error during upload."));
      x.send(form);
    }),
};
export const conversations = {
  list: () => json<Conversation[]>(url("conversations")),
  get: (id: string) => json<ConversationDetail>(url("conversation", id)),
  remove: (id: string) => json<void>(url("conversation", id), "DELETE"),
};
type Handlers = { meta: (m: { conversation_id: string; sources: Source[] }) => void; token: (t: string) => void };
// SSE events from /chat/stream: meta {conversation_id,sources}, token {content}, done {...}, error {detail}
export async function streamAnswer(body: ChatRequest, signal: AbortSignal, h: Handlers) {
  const r = await request(url("stream"), { method: "POST", body: JSON.stringify(body), signal, headers: { Accept: "text/event-stream" } });
  if (!r.body) throw new Error("The server sent no stream.");
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) {
      throw new Error("The answer stream ended unexpectedly.");
    }
    buffer = (buffer + value).replace(/\r\n/g, "\n");
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop()!;
    for (const block of blocks) {
      const event = block.match(/^event: ?(.*)$/m)?.[1];
      const raw = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.replace(/^data: ?/, "")).join("\n");
      const data = raw ? JSON.parse(raw) : {};
      if (event === "meta") h.meta(data);
      else if (event === "token") h.token(data.content);
      else if (event === "error") throw new Error(data.detail ?? "Answer generation failed.");
      else if (event === "done") { await reader.cancel(); return data; }
    }
  }
}

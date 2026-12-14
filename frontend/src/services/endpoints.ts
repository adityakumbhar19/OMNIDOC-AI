// Verified against backend/app/api/v1/*.py. Paths are relative to VITE_API_BASE_URL.
export const ENDPOINTS = {
  register: "/auth/register",           // POST JSON {name,email,password} -> User
  login: "/auth/login",                 // POST form {username,password} -> {access_token,token_type}
  me: "/auth/me",                       // GET -> User
  documents: "/documents",              // GET -> {documents,total}
  upload: "/documents/upload",          // POST multipart, one PDF in field "file"
  document: "/documents/:id",           // DELETE -> 204
  ingest: "/documents/:id/ingest",      // POST -> 202 {status:"processing"}
  conversations: "/chat/conversations", // GET -> Conversation[]
  conversation: "/chat/conversations/:id", // GET -> {conversation,messages}; DELETE -> 204
  stream: "/chat/stream",               // POST {question,conversation_id?,top_k?} -> SSE
} as const;

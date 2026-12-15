export type User = { id: string; full_name: string; email: string; is_active: boolean; created_at: string };
export type Doc = { id: string; original_filename: string; content_type: string; file_size_bytes: number; sha256: string; status: string; created_at: string };
export type Conversation = { id: string; title: string; created_at: string; updated_at: string };
export type Source = { document_id: string | null; source: string | null; page: number | null };
export type Message = { id: string; conversation_id: string; role: "user" | "assistant"; content: string; sources: Source[]; created_at: string };
export type ConversationDetail = { conversation: Conversation; messages: Message[] };
export type ChatRequest = { question: string; conversation_id?: string; top_k?: number };

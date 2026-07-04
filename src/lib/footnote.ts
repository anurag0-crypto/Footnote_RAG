import { supabase } from "@/integrations/supabase/client";

export type DocumentRow = {
  id: string;
  filename: string;
  content_type: string | null;
  storage_path: string;
  num_chunks: number;
  status: string;
  error_message: string | null;
  uploaded_at: string;
};

export type ConversationRow = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

export type Source = {
  n: number;
  id: string;
  document_id: string;
  filename: string;
  page: number | null;
  snippet: string;
  score: number;
};

export type MessageRow = {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  sources: Source[] | null;
  confidence: string | null;
  search_mode: string | null;
  created_at: string;
};

export function formatRelative(iso: string) {
  const d = new Date(iso).getTime();
  const s = Math.floor((Date.now() - d) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function fileKind(name: string): { label: string; hue: number } {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, { label: string; hue: number }> = {
    pdf:  { label: "PDF",  hue: 12 },
    docx: { label: "DOCX", hue: 210 },
    doc:  { label: "DOC",  hue: 210 },
    txt:  { label: "TXT",  hue: 100 },
    md:   { label: "MD",   hue: 260 },
    csv:  { label: "CSV",  hue: 40 },
  };
  return map[ext] ?? { label: ext.toUpperCase() || "FILE", hue: 60 };
}

export async function getSessionToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function invokeChatStream(
  body: { conversation_id: string; message: string; doc_ids?: string[]; search_mode: string },
  onEvent: (ev: { type: string; [k: string]: unknown }) => void,
) {
  const token = await getSessionToken();
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chat`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token ?? ""}`,
      apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    throw new Error(`chat: ${res.status} ${await res.text().catch(() => "")}`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const l = line.trim();
      if (!l.startsWith("data:")) continue;
      const data = l.slice(5).trim();
      if (!data) continue;
      try {
        const ev = JSON.parse(data);
        onEvent(ev);
      } catch { /* ignore */ }
    }
  }
}

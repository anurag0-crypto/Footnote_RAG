import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { invokeChatStream, type MessageRow, type Source } from "@/lib/footnote";
import { Button } from "@/components/ui/button";
import { Send, ChevronDown, ChevronRight, BookOpen } from "lucide-react";

type SearchMode = "hybrid" | "semantic" | "keyword";

type Props = {
  conversationId: string | null;
  docScope: string[]; // empty => all
  onConversationTouched: () => void;
};

export function ReadingRoom({ conversationId, docScope, onConversationTouched }: Props) {
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [streamSources, setStreamSources] = useState<Source[]>([]);
  const [streamConfidence, setStreamConfidence] = useState<string>("");
  const [followups, setFollowups] = useState<string[]>([]);
  const [mode, setMode] = useState<SearchMode>("hybrid");
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setFollowups([]);
    setStreamText("");
    setStreamSources([]);
    if (!conversationId) { setMessages([]); return; }
    supabase.from("messages").select("*").eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .then(({ data }) => setMessages((data ?? []) as MessageRow[]));
  }, [conversationId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, streamText]);

  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 220) + "px";
  }, [input]);

  const send = async () => {
    const text = input.trim();
    if (!text || !conversationId || streaming) return;
    setInput("");
    setFollowups([]);
    // optimistic user message
    setMessages((m) => [...m, {
      id: `tmp-${Date.now()}`, conversation_id: conversationId, role: "user",
      content: text, sources: null, confidence: null, search_mode: mode,
      created_at: new Date().toISOString(),
    }]);
    setStreaming(true);
    setStreamText("");
    setStreamSources([]);
    setStreamConfidence("");
    try {
      let full = "";
      await invokeChatStream(
        { conversation_id: conversationId, message: text, doc_ids: docScope.length ? docScope : undefined, search_mode: mode },
        (ev) => {
          if (ev.type === "sources") {
            setStreamSources((ev.sources as Source[]) ?? []);
            setStreamConfidence(String(ev.confidence ?? ""));
          } else if (ev.type === "meta") {
            setStreamSources((ev.sources as Source[]) ?? []);
            setStreamConfidence(String(ev.confidence ?? ""));
          } else if (ev.type === "token") {
            full += String(ev.text ?? "");
            setStreamText(full);
          }

        },
      );
      // Reload messages from DB
      const { data } = await supabase.from("messages").select("*").eq("conversation_id", conversationId)
        .order("created_at", { ascending: true });
      setMessages((data ?? []) as MessageRow[]);
      setStreamText("");
      setStreamSources([]);
      onConversationTouched();
      // Follow-ups
      supabase.functions.invoke("suggest-followups", { body: { question: text, answer: full } })
        .then(({ data }) => setFollowups((data?.suggestions ?? []) as string[]))
        .catch(() => {});
    } catch (e: any) {
      console.error(e);
      setMessages((m) => [...m, {
        id: `err-${Date.now()}`, conversation_id: conversationId, role: "assistant",
        content: `Something went wrong: ${e?.message ?? e}`,
        sources: [], confidence: "Low", search_mode: mode,
        created_at: new Date().toISOString(),
      }]);
    } finally {
      setStreaming(false);
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const currentAssistantPreview = streaming ? {
    id: "stream", conversation_id: conversationId ?? "", role: "assistant" as const,
    content: streamText, sources: streamSources, confidence: streamConfidence,
    search_mode: mode, created_at: new Date().toISOString(),
  } : null;

  return (
    <main className="flex-1 flex flex-col h-screen">
      {/* Header */}
      <header className="h-14 border-b px-6 flex items-center justify-between shrink-0">
        <div>
          <h1 className="font-display text-lg font-semibold">The Reading Room</h1>
          <p className="text-[11px] font-mono text-muted-foreground">
            {docScope.length === 0 ? "Searching all documents" : `Scoped to ${docScope.length} document${docScope.length > 1 ? "s" : ""}`}
          </p>
        </div>
        <SegmentedMode value={mode} onChange={setMode} />
      </header>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto paper-grain">
        <div className="max-w-3xl mx-auto px-6 py-8 space-y-6">
          {!conversationId ? (
            <EmptyPanel title="Open a chapter" body="Start a new conversation from the left, or pick one from your Reading Log." />
          ) : messages.length === 0 && !streaming ? (
            <EmptyPanel title="Ask your first question" body="Answers are grounded in your documents when possible -- and Footnote will fall back to general knowledge, clearly labeled, when they're not." />
          ) : null}

          {messages.map((m) => (
            <MessageView key={m.id} m={m} />
          ))}
          {currentAssistantPreview && <MessageView m={currentAssistantPreview} streaming />}

          {followups.length > 0 && !streaming && (
            <div className="pt-2 flex flex-wrap gap-2">
              {followups.map((q, i) => (
                <button key={i}
                  onClick={() => { setInput(q); setTimeout(() => send(), 0); }}
                  className="text-xs px-3 py-1.5 rounded-full border border-primary/30 text-primary bg-primary/5 hover:bg-primary/10 transition"
                >{q}</button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="border-t bg-background p-4 shrink-0">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-end gap-2 border rounded-lg bg-card p-2 focus-within:ring-2 focus-within:ring-ring">
            <textarea
              ref={taRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKey}
              disabled={!conversationId || streaming}
              placeholder={conversationId ? "Ask a question of your documents\u2026" : "Open or start a conversation to begin."}
              className="flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none disabled:opacity-50 min-h-[36px] max-h-[220px]"
            />
            <Button size="icon" onClick={send} disabled={!input.trim() || !conversationId || streaming}>
              <Send className="w-4 h-4" />
            </Button>
          </div>
          <p className="text-[10px] font-mono text-muted-foreground mt-1.5 text-center">
            Enter to send \u00b7 Shift+Enter for a new line
          </p>
        </div>
      </div>
    </main>
  );
}

function SegmentedMode({ value, onChange }: { value: SearchMode; onChange: (v: SearchMode) => void }) {
  const opts: SearchMode[] = ["hybrid", "semantic", "keyword"];
  return (
    <div className="flex p-1 bg-muted rounded-md">
      {opts.map((o) => (
        <button key={o}
          onClick={() => onChange(o)}
          className={`px-3 py-1 text-xs font-mono capitalize rounded transition ${value === o ? "bg-background shadow-sm text-foreground" : "text-muted-foreground"}`}
        >{o}</button>
      ))}
    </div>
  );
}

function EmptyPanel({ title, body }: { title: string; body: string }) {
  return (
    <div className="text-center py-20">
      <BookOpen className="w-8 h-8 mx-auto text-muted-foreground/60" />
      <h2 className="font-display text-2xl mt-3 text-foreground/80">{title}</h2>
      <p className="text-sm text-muted-foreground mt-2 max-w-md mx-auto italic" style={{fontFamily:'var(--font-display)'}}>{body}</p>
    </div>
  );
}

function highlightSource(id: string) {
  const el = document.getElementById(`src-${id}`);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 1400);
}

function MessageView({ m, streaming = false }: { m: MessageRow; streaming?: boolean }) {
  const [openSources, setOpenSources] = useState(false);
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] bg-primary text-primary-foreground rounded-2xl rounded-br-sm px-4 py-2.5 text-sm whitespace-pre-wrap">
          {m.content}
        </div>
      </div>
    );
  }
  const sources = (m.sources ?? []) as Source[];
  const confLower = (m.confidence ?? "").toLowerCase();
  return (
    <div className="flex justify-start">
      <div className="max-w-[92%] w-full bg-card border rounded-lg shadow-sm p-4">
        <div className="flex items-start justify-between gap-3 mb-2">
          <span className="font-display text-xs uppercase tracking-widest text-muted-foreground">Footnote answers</span>
          {m.confidence === "General" ? (
            <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded border border-secondary/40 text-secondary bg-secondary/5">
              General knowledge
            </span>
          ) : m.confidence ? (
            <span className={`confidence-stamp ${confLower}`}>
              {m.confidence} confidence
            </span>
          ) : null}

        </div>
        <div className="text-[15px] leading-relaxed whitespace-pre-wrap">
          <RenderWithCitations text={m.content} onCite={highlightSource} sources={sources} />
          {streaming && <span className="stream-cursor" />}
        </div>
        {sources.length > 0 && (
          <div className="mt-4 border-t pt-3">
            <button
              onClick={() => setOpenSources((v) => !v)}
              className="text-xs font-mono uppercase tracking-wider text-muted-foreground hover:text-foreground flex items-center gap-1"
            >
              {openSources ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              Sources ({sources.length})
            </button>
            {openSources && (
              <ul className="mt-3 space-y-2">
                {sources.map((s) => (
                  <li key={s.n} id={`src-${s.id}`} className="source-card border rounded-md p-3 bg-background/50">
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="citation-marker" style={{ position: "static", verticalAlign: "middle" }}>{s.n}</span>
                        <span className="font-medium truncate max-w-[280px]">{s.filename}</span>
                        {s.page && <span className="font-mono text-[10px] text-muted-foreground">p.{s.page}</span>}
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground">score {s.score.toFixed(2)}</span>
                    </div>
                    <div className="h-1 rounded-full bg-muted overflow-hidden mb-2">
                      <div className="h-full bg-primary" style={{ width: `${Math.min(100, Math.max(6, s.score * 100))}%` }} />
                    </div>
                    <p className="text-xs text-muted-foreground line-clamp-3">{s.snippet}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function RenderWithCitations({ text, onCite, sources }: { text: string; onCite: (id: string) => void; sources: Source[] }) {
  // Split around [1], [2] etc but keep them
  const parts = text.split(/(\[\d+\])/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = part.match(/^\[(\d+)\]$/);
        if (m) {
          const n = parseInt(m[1], 10);
          const src = sources.find((s) => s.n === n);
          return (
            <span
              key={i}
              className="citation-marker"
              onClick={() => src && onCite(src.id)}
              title={src ? `${src.filename}${src.page ? `, p.${src.page}` : ""}` : `Source [${n}]`}
            >{n}</span>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

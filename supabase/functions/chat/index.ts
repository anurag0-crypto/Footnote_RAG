// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const AI_BASE = "https://ai.gateway.lovable.dev/v1";
const CHAT_MODEL = "google/gemini-2.5-flash";

async function embed(text: string): Promise<number[]> {
  const res = await fetch(`${AI_BASE}/embeddings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${LOVABLE_API_KEY}` },
    body: JSON.stringify({ model: "openai/text-embedding-3-small", input: text }),
  });
  if (!res.ok) throw new Error(`embed: ${res.status}`);
  const j = await res.json();
  return j.data[0].embedding;
}

async function aiJson(messages: any[], temperature = 0.2): Promise<string> {
  const res = await fetch(`${AI_BASE}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${LOVABLE_API_KEY}` },
    body: JSON.stringify({ model: CHAT_MODEL, messages, temperature }),
  });
  if (!res.ok) throw new Error(`ai: ${res.status} ${await res.text()}`);
  const j = await res.json();
  return j.choices[0].message.content ?? "";
}

function rrf(lists: { id: string }[][], k = 60): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((item, i) => {
      scores.set(item.id, (scores.get(item.id) ?? 0) + 1 / (k + i + 1));
    });
  }
  return scores;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace("Bearer ", "");
    if (!jwt) return new Response("unauthorized", { status: 401, headers: corsHeaders });

    const admin = createClient(SUPABASE_URL, SERVICE_KEY);
    const { data: userRes } = await admin.auth.getUser(jwt);
    const user = userRes.user;
    if (!user) return new Response("unauthorized", { status: 401, headers: corsHeaders });

    const body = await req.json();
    const { conversation_id, message, doc_ids, search_mode = "hybrid" } = body;
    if (!conversation_id || !message) throw new Error("missing fields");

    // Save user message + prior history
    await admin.from("messages").insert({
      conversation_id, user_id: user.id, role: "user", content: message, search_mode,
    });
    const { data: prior } = await admin
      .from("messages")
      .select("role, content")
      .eq("conversation_id", conversation_id)
      .order("created_at", { ascending: true })
      .limit(20);

    // Title from first user message if still default
    const { data: conv } = await admin.from("conversations").select("title").eq("id", conversation_id).single();
    if (conv?.title === "New conversation") {
      const t = message.slice(0, 60).replace(/\n/g, " ");
      await admin.from("conversations").update({ title: t }).eq("id", conversation_id);
    }

    // Condense
    let query = message;
    const history = (prior ?? []).slice(0, -1);
    if (history.length > 0) {
      try {
        const condensed = await aiJson([
          { role: "system", content: "Rewrite the user's latest message as a standalone search query using the conversation context. Output only the query, no quotes." },
          ...history.map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content })),
          { role: "user", content: `Latest message: ${message}\nStandalone query:` },
        ], 0);
        if (condensed.trim()) query = condensed.trim();
      } catch (_) { /* fallback to raw */ }
    }

    const scopeDocs = Array.isArray(doc_ids) && doc_ids.length > 0 ? doc_ids : null;

    // Retrieve
    let semantic: any[] = [];
    let keyword: any[] = [];
    if (search_mode === "semantic" || search_mode === "hybrid") {
      const vec = await embed(query);
      const { data } = await admin.rpc("match_chunks_semantic", {
        query_embedding: vec, match_user_id: user.id, doc_ids: scopeDocs, match_count: 15,
      });
      semantic = data ?? [];
    }
    if (search_mode === "keyword" || search_mode === "hybrid") {
      const { data } = await admin.rpc("match_chunks_keyword", {
        query_text: query, match_user_id: user.id, doc_ids: scopeDocs, match_count: 15,
      });
      keyword = data ?? [];
    }

    // Fuse
    const fusedScores = rrf([semantic, keyword]);
    const byId = new Map<string, any>();
    [...semantic, ...keyword].forEach((r) => byId.set(r.id, r));
    const fused = [...fusedScores.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([id]) => byId.get(id))
      .filter(Boolean);

    // Rerank via LLM
    let top: any[] = fused.slice(0, 5);
    if (fused.length > 0) {
      try {
        const passages = fused.map((c, i) => `[${i}] ${c.content.slice(0, 500)}`).join("\n\n");
        const scoreStr = await aiJson([
          { role: "system", content: `You score passage relevance to a query on 0-10 (10 = directly answers). Respond ONLY with a JSON array of numbers, one per passage, e.g. [8,3,0,7,...]. Length must equal the number of passages.` },
          { role: "user", content: `Query: ${query}\n\nPassages:\n${passages}` },
        ], 0);
        const m = scoreStr.match(/\[[\s\S]*\]/);
        if (m) {
          const arr = JSON.parse(m[0]);
          if (Array.isArray(arr) && arr.length === fused.length) {
            top = fused
              .map((c, i) => ({ c, s: Number(arr[i]) || 0 }))
              .sort((a, b) => b.s - a.s)
              .slice(0, 5)
              .map(({ c, s }) => ({ ...c, rerank_score: s }));
          }
        }
      } catch (_) { /* fallback fused */ }
    }

    const sources = top.map((c, i) => ({
      n: i + 1,
      id: c.id,
      document_id: c.document_id,
      filename: c.filename,
      page: c.page,
      snippet: c.content.slice(0, 240),
      score: Number((c.rerank_score ?? c.similarity ?? c.rank ?? 0).toFixed(3)),
    }));

    // Confidence from top score (rerank 0-10 or similarity 0-1)
    let confidence = "Low";
    if (top.length > 0) {
      const raw = top[0].rerank_score ?? top[0].similarity ?? top[0].rank ?? 0;
      const norm = top[0].rerank_score != null ? raw / 10 : raw;
      confidence = norm >= 0.7 ? "High" : norm >= 0.4 ? "Medium" : "Low";
    }

    // System prompt
    const sourceBlocks = sources
      .map((s) => `[${s.n}] (${s.filename}${s.page ? `, p.${s.page}` : ""})\n${top[s.n - 1].content}`)
      .join("\n\n---\n\n");
    const hasSources = sources.length > 0;
    const system = `You are Footnote, a research assistant.

You have two answering modes:

1. GROUNDED MODE — When the numbered source blocks below are relevant to the user's question, answer using ONLY those sources and cite inline like [1] or [2][3] after each claim drawn from them. Never invent facts and never invent citation numbers.

2. GENERAL KNOWLEDGE MODE — When the source blocks are missing, empty, or clearly not relevant to the user's question (for example, casual chit-chat, general knowledge questions, or topics the documents don't touch), answer from your own general knowledge instead of refusing. In this mode you MUST:
   - Begin the message with exactly this sentence on its own line: "_General knowledge — not from your uploaded documents._"
   - Do NOT use citation markers like [1], [2], etc. anywhere in the answer.
   - Be clear and helpful, and note if you're uncertain.

Choose the mode per message based on whether the sources actually address the question. Do not mix: either cite from the sources, or use the general-knowledge disclaimer with no citations.

=== SOURCES ===
${hasSources ? sourceBlocks : "(no sources found)"}
=== END SOURCES ===`;

    // Stream response
    const stream = new ReadableStream({
      async start(controller) {
        const enc = new TextEncoder();
        const send = (obj: any) => controller.enqueue(enc.encode(`data: ${JSON.stringify(obj)}\n\n`));
        send({ type: "sources", sources, confidence });


        let full = "";
        try {
          const upstream = await fetch(`${AI_BASE}/chat/completions`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${LOVABLE_API_KEY}` },
            body: JSON.stringify({
              model: CHAT_MODEL,
              stream: true,
              temperature: 0.3,
              messages: [
                { role: "system", content: system },
                ...(prior ?? []).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content })),
              ],
            }),
          });
          if (!upstream.ok || !upstream.body) throw new Error(`ai stream: ${upstream.status}`);
          const reader = upstream.body.getReader();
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
              if (data === "[DONE]") continue;
              try {
                const j = JSON.parse(data);
                const delta = j.choices?.[0]?.delta?.content ?? "";
                if (delta) {
                  full += delta;
                  send({ type: "token", text: delta });
                }
              } catch (_) { /* ignore */ }
            }
          }
        } catch (e: any) {
          send({ type: "error", message: String(e?.message ?? e) });
        }

        // Detect general-knowledge mode: either no sources, or the model
        // used the disclaimer / omitted all citations.
        const usedCitation = /\[\d+\]/.test(full);
        const usedDisclaimer = /general knowledge/i.test(full.slice(0, 200));
        const isGeneral = !hasSources || usedDisclaimer || !usedCitation;
        const finalConfidence = isGeneral ? "General" : confidence;
        const finalSources = isGeneral ? [] : sources;
        send({ type: "meta", confidence: finalConfidence, sources: finalSources });

        // Persist assistant message
        await admin.from("messages").insert({
          conversation_id, user_id: user.id, role: "assistant",
          content: full, sources: finalSources, confidence: finalConfidence, search_mode,
        });
        await admin.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversation_id);
        send({ type: "done" });
        controller.close();
      },
    });


    return new Response(stream, {
      headers: {
        ...corsHeaders,
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
      },
    });
  } catch (e: any) {
    console.error("chat error", e);
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

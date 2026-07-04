// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { extractText, getDocumentProxy } from "https://esm.sh/unpdf@0.12.1";
import mammoth from "npm:mammoth@1.8.0";
import { corsHeaders } from "../_shared/cors.ts";

const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

type PageText = { page: number; text: string };

async function extractPdf(bytes: Uint8Array): Promise<PageText[]> {
  const pdf = await getDocumentProxy(bytes);
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const pages: string[] = Array.isArray(text) ? text : [String(text)];
  const out: PageText[] = [];
  for (let i = 0; i < totalPages; i++) {
    out.push({ page: i + 1, text: pages[i] ?? "" });
  }
  return out;
}

async function extractDocx(bytes: Uint8Array): Promise<PageText[]> {
  const { value } = await mammoth.extractRawText({ buffer: bytes as any });
  return [{ page: 1, text: value }];
}

function extractPlain(bytes: Uint8Array): PageText[] {
  return [{ page: 1, text: new TextDecoder().decode(bytes) }];
}

function chunkText(pages: PageText[], target = 900, overlap = 150) {
  const chunks: { content: string; page: number }[] = [];
  for (const { page, text } of pages) {
    const paragraphs = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    let buf = "";
    for (const p of paragraphs) {
      if (buf.length + p.length + 2 > target && buf.length > 0) {
        chunks.push({ content: buf.trim(), page });
        const tail = buf.slice(Math.max(0, buf.length - overlap));
        buf = tail + "\n\n" + p;
      } else {
        buf = buf ? buf + "\n\n" + p : p;
      }
      while (buf.length > target * 1.5) {
        chunks.push({ content: buf.slice(0, target).trim(), page });
        buf = buf.slice(target - overlap);
      }
    }
    if (buf.trim()) chunks.push({ content: buf.trim(), page });
  }
  return chunks.filter((c) => c.content.length > 20);
}

async function embed(texts: string[]): Promise<number[][]> {
  const res = await fetch("https://ai.gateway.lovable.dev/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${LOVABLE_API_KEY}`,
    },
    body: JSON.stringify({ model: "openai/text-embedding-3-small", input: texts }),
  });
  if (!res.ok) throw new Error(`embed failed: ${res.status} ${await res.text()}`);
  const j = await res.json();
  return j.data.map((d: any) => d.embedding);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  let documentId: string | null = null;
  try {
    const body = await req.json();
    documentId = body.document_id;
    if (!documentId) throw new Error("document_id required");

    const { data: doc, error: docErr } = await admin.from("documents").select("*").eq("id", documentId).single();
    if (docErr || !doc) throw new Error("document not found");

    const { data: file, error: dlErr } = await admin.storage.from("documents").download(doc.storage_path);
    if (dlErr || !file) throw new Error(`download failed: ${dlErr?.message}`);
    const bytes = new Uint8Array(await file.arrayBuffer());

    const name = doc.filename.toLowerCase();
    let pages: PageText[];
    if (name.endsWith(".pdf") || doc.content_type === "application/pdf") pages = await extractPdf(bytes);
    else if (name.endsWith(".docx")) pages = await extractDocx(bytes);
    else pages = extractPlain(bytes);

    const chunks = chunkText(pages);
    if (chunks.length === 0) throw new Error("no text extracted");

    // Embed in batches of 64
    const rows: any[] = [];
    for (let i = 0; i < chunks.length; i += 64) {
      const batch = chunks.slice(i, i + 64);
      const vectors = await embed(batch.map((c) => c.content));
      batch.forEach((c, j) => {
        rows.push({
          document_id: doc.id,
          user_id: doc.user_id,
          chunk_index: i + j,
          page: c.page,
          content: c.content,
          embedding: vectors[j],
        });
      });
    }

    // Insert in chunks
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await admin.from("chunks").insert(rows.slice(i, i + 200));
      if (error) throw error;
    }

    await admin.from("documents").update({ status: "ready", num_chunks: rows.length, error_message: null }).eq("id", doc.id);
    return new Response(JSON.stringify({ ok: true, chunks: rows.length }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("ingest error", e);
    if (documentId) {
      await admin.from("documents").update({ status: "error", error_message: String(e?.message ?? e) }).eq("id", documentId);
    }
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

// deno-lint-ignore-file no-explicit-any
import { corsHeaders } from "../_shared/cors.ts";
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const { question, answer } = await req.json();
    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${LOVABLE_API_KEY}` },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        temperature: 0.5,
        messages: [
          { role: "system", content: `Given a question and an answer, propose 3 short natural follow-up questions a curious reader would ask next. Respond ONLY with a JSON array of exactly 3 strings, no prose. Example: ["What about X?","How does Y compare?","When was Z?"]` },
          { role: "user", content: `Question: ${question}\n\nAnswer: ${answer}` },
        ],
      }),
    });
    const j = await res.json();
    const text: string = j.choices?.[0]?.message?.content ?? "[]";
    const m = text.match(/\[[\s\S]*\]/);
    let arr: string[] = [];
    try { arr = m ? JSON.parse(m[0]) : []; } catch (_) { arr = []; }
    arr = arr.filter((x) => typeof x === "string").slice(0, 3);
    return new Response(JSON.stringify({ suggestions: arr }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: String(e?.message ?? e), suggestions: [] }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

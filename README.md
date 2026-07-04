# Footnote (Lovable / Supabase build)

A retrieval-augmented-generation chat app: upload documents, ask questions, get answers grounded strictly in your sources with inline numbered citations. This is the **Lovable-generated build** — React (TanStack Start) + Supabase (Postgres/pgvector + Edge Functions + Auth + Storage), deployed live at:

**https://footnote-rag-app.lovable.app**
Editor: https://lovable.dev/projects/3c898748-b1a6-46f2-847f-3cb40f3af4ee

> There's a second, independent implementation of this same assignment — a Python/FastAPI + ChromaDB backend with a vanilla-JS frontend — built directly rather than through Lovable. Both satisfy every required and bonus feature; this repo is the Lovable/TypeScript one.

## What's implemented

- **Auth** — Supabase Auth, email + password, sign up / sign in
- **Upload & manage documents** — PDF, DOCX, TXT, MD, CSV, drag-and-drop, 20MB limit, per-document delete
- **Retrieval** — OpenAI `text-embedding-3-small` embeddings stored in `pgvector`, plus Postgres full-text search for keyword matching
- **Hybrid search** — semantic + keyword results fused with Reciprocal Rank Fusion; a Hybrid/Semantic/Keyword toggle in the UI
- **Reranking** — the fused top candidates are re-scored by an LLM call (0–10 relevance) before the final 5 are used
- **Grounded, cited generation** — numbered inline citations `[1]`, `[2][3]`; clicking one scrolls to and highlights the matching source card
- **Conversation memory** — follow-up questions are condensed against chat history into a standalone search query before retrieval
- **Streaming** — token-by-token via Server-Sent Events
- **Multi-document querying** — scope a question to all documents or a hand-picked subset
- **Confidence badge** + **auto-suggested follow-up questions** on every answer
- Model calls run through **Lovable's built-in AI Gateway** — no OpenAI/Anthropic key to manage yourself; it runs on your Lovable AI credits

## Architecture

```
Browser (React / TanStack Start)
   │  Supabase JS client (auth, database, storage)
   ▼
Supabase
   ├─ Postgres: profiles, documents, chunks (pgvector), conversations, messages — all RLS-scoped per user
   ├─ Storage: private "documents" bucket, one folder per user
   ├─ Auth: email/password
   └─ Edge Functions (Deno):
        ├─ ingest-document   → parse, chunk, embed, insert chunks, mark document ready
        ├─ chat              → condense → hybrid retrieve (match_chunks_semantic + match_chunks_keyword)
        │                       → RRF fuse → LLM rerank → grounded prompt → stream via SSE → persist
        └─ suggest-followups → 3 short follow-up questions from the last Q&A
```

The two RPC functions (`match_chunks_semantic`, `match_chunks_keyword`) live in the database migrations and do the actual vector/text search server-side, close to the data.

## Project structure

```
src/
  components/
    footnote/          # the two app-specific components
      Stacks.tsx        # sidebar: upload, document list, scope checkboxes, conversation log
      ReadingRoom.tsx    # main chat panel: messages, citations, sources, streaming, follow-ups
    ui/                 # shadcn/ui primitives (only the 5 this app actually uses — see note below)
  routes/               # TanStack Start file-based routes (/, /auth)
  integrations/supabase/ # generated Supabase client + auth middleware
  lib/footnote.ts        # shared types + the SSE-streaming fetch helper
  styles.css              # design tokens: paper/ink/brick-red/teal palette, Fraunces/IBM Plex fonts
supabase/
  functions/            # the three edge functions described above
  migrations/           # schema, RLS policies, pgvector + full-text indexes, RPC functions
```

**Note on `src/components/ui/`:** Lovable's default template scaffolds ~40 shadcn/ui components. This app only imports 5 of them (`button`, `checkbox`, `input`, `label`, `sonner`), so that's all that's included here — everything else was genuinely unused. If you extend the app and need another one, `npx shadcn@latest add <component>` regenerates it in seconds.

## Running this locally

This project needs a Supabase backend, so unlike a plain static site you can't just `npm install && npm run dev` against nothing — either use the already-provisioned Supabase project (fastest) or connect your own.

**Using the existing Supabase project (fastest):**
```bash
bun install   # or npm install
bun dev       # or npm run dev
```
`.env` already has the project's public URL and anon key — that's enough for the frontend to talk to the already-deployed database, auth, storage, and edge functions.

**Connecting your own Supabase project instead:**
1. Create a project at supabase.com, enable the `vector` extension (Database → Extensions).
2. Run the two files in `supabase/migrations/` against it (SQL Editor, in order).
3. Create a private Storage bucket named `documents`.
4. Deploy the three functions in `supabase/functions/` (`supabase functions deploy`).
5. Set the `LOVABLE_API_KEY` secret for the edge functions (or swap in your own OpenAI-compatible endpoint in `chat/index.ts` and `ingest-document/index.ts` if not running inside Lovable).
6. Replace the values in `.env` with your new project's URL and anon key.

## Continuing to build

Open the editor link above and keep prompting Lovable — that's how this project was actually built (see the commit history / message log in the editor for the exact prompts used). Pushing this repo to your own GitHub and connecting it back to the Lovable project (Settings → GitHub) keeps both in sync.

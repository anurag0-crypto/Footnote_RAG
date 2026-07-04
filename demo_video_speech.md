# Demo video speech (≈4 minutes)

Read this roughly as-is, pausing where noted to let the screen catch up. Total run time lands around 3:45–4:30 depending on pace.

---

**[0:00 – 0:25] Intro**

"Hi, I'm going to walk through Footnote — a retrieval-augmented generation app I built for this assignment. Footnote lets you upload your own documents and ask questions about them, and every answer comes back with numbered citations pointing to the exact passage it came from. It also knows when your documents don't have the answer, and can fall back to general knowledge instead of just refusing — I'll show that at the end."

*(Show the live app URL in the browser: footnote-rag-app.lovable.app)*

---

**[0:25 – 0:55] Architecture, in one breath**

"Under the hood, it's a React frontend talking to Supabase. Documents get chunked and embedded with OpenAI's text-embedding-3-small, stored in Postgres using pgvector. When you ask a question, an edge function runs two searches in parallel — a semantic vector search and a keyword full-text search — and combines them with Reciprocal Rank Fusion. The top candidates get reranked by an LLM call for relevance, and only then does it generate the final, cited answer, streamed back token by token."

*(Optional: briefly show the README architecture diagram or the migrations folder)*

---

**[0:55 – 1:15] Sign up**

"Let's see it working. I'll create an account — Supabase handles auth here."

*(Register a new account on screen)*

---

**[1:15 – 2:00] Upload the stacks**

"Now I'll add a few documents to what I call 'The Stacks' — it accepts PDF, DOCX, TXT, Markdown, and CSV. I'll drop in a couple of different file types."

*(Drag in 2–3 files of different types; point at the status changing from 'processing' to 'ready' with a chunk count)*

"Each one gets parsed, chunked with page numbers tracked for PDFs, embedded, and indexed — that status badge updates live as it finishes."

---

**[2:00 – 2:50] Ask a question, with citations**

"Now the core feature — I'll ask a question that's actually answerable from these documents."

*(Type a real question, let it stream)*

"Notice the answer is streaming in token by token, and it already showed me a confidence badge and the source list before the text even finished. Each citation number is clickable —"

*(Click a [1] citation marker)*

"— and it jumps straight to the matching source card, with the filename, page number if it has one, a relevance score, and the actual snippet it pulled from."

---

**[2:50 – 3:15] Follow-up questions and hybrid search**

"I'll ask a natural follow-up that only makes sense with context — Footnote condenses it against the conversation history before searching, so it retrieves correctly."

*(Ask a follow-up like "what about its cost?" or similar)*

"And up here I can flip between Hybrid, Semantic-only, and Keyword-only search — keyword mode is what catches an exact term or code that semantic search alone might blur."

*(Toggle the mode selector)*

---

**[3:15 – 3:40] Multi-document scoping and management**

"I can also scope a question to just one document instead of all of them —"

*(Uncheck all but one document in the sidebar, ask a question)*

"— and delete a document entirely, which removes it from the stacks and from search."

*(Delete a document)*

---

**[3:40 – 4:15] General knowledge fallback**

"Last thing: Footnote isn't locked to only answering from your documents. If I ask something completely unrelated —"

*(Ask something with no connection to the uploaded docs, e.g. "what's the capital of Australia?")*

"— it still answers, but it's upfront about it: you get this 'General knowledge' tag instead of a confidence badge, and no citations, so it's always obvious whether an answer came from your documents or not."

---

**[4:15 – end] Wrap-up**

"That's Footnote — hybrid search, reranking, streaming, citations, conversation memory, multi-document scoping, and a general-knowledge fallback, all built on Supabase and deployed live. Thanks for watching."

---

### Recording checklist
- Zoom your browser so text is legible in the recording.
- Have 2–3 short real documents ready beforehand (a PDF, a DOCX or TXT) with content you can actually ask about.
- Pick one question you know the documents answer well, and one that's clearly unrelated, before you hit record.
- Leave a beat of silence after each streamed answer finishes so it's watchable at normal speed.

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fileKind, formatRelative, type ConversationRow, type DocumentRow } from "@/lib/footnote";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { BookMarked, LogOut, Plus, Trash2, Upload, MessagesSquare, Loader2, AlertCircle, FileText } from "lucide-react";
import { toast } from "sonner";

type Props = {
  userEmail: string;
  documents: DocumentRow[];
  conversations: ConversationRow[];
  activeConvId: string | null;
  selectedDocs: string[]; // if empty => all
  onSelectAll: (all: boolean) => void;
  onToggleDoc: (id: string) => void;
  onNewConv: () => void;
  onOpenConv: (id: string) => void;
  onReloadDocs: () => void;
  onReloadConvs: () => void;
  onSignOut: () => void;
};

const ACCEPTED = ".pdf,.docx,.txt,.md,.csv";
const ACCEPTED_EXTS = ["pdf", "docx", "txt", "md", "csv"];
const MAX_BYTES = 20 * 1024 * 1024;

export function Stacks(p: Props) {
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const allSelected = p.selectedDocs.length === 0;

  const uploadFiles = useCallback(async (files: FileList | File[]) => {
    const { data: userData } = await supabase.auth.getUser();
    const user = userData.user;
    if (!user) return;
    for (const file of Array.from(files)) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      if (!ACCEPTED_EXTS.includes(ext)) { toast.error(`${file.name}: unsupported file type (${ext || "unknown"})`); continue; }
      if (file.size > MAX_BYTES) { toast.error(`${file.name} exceeds 20MB`); continue; }
      const path = `${user.id}/${crypto.randomUUID()}-${file.name}`;
      const { error: upErr } = await supabase.storage.from("documents").upload(path, file, {
        contentType: file.type || "application/octet-stream",
      });
      if (upErr) { toast.error(`Upload failed: ${upErr.message}`); continue; }
      const { data: doc, error: insErr } = await supabase.from("documents").insert({
        user_id: user.id,
        filename: file.name,
        content_type: file.type || null,
        storage_path: path,
        status: "processing",
      }).select().single();
      if (insErr || !doc) { toast.error(`DB error: ${insErr?.message}`); continue; }
      p.onReloadDocs();
      // Fire ingest
      supabase.functions.invoke("ingest-document", { body: { document_id: doc.id } })
        .then(() => p.onReloadDocs())
        .catch((e) => {
          console.error(e);
          toast.error(`Ingest failed for ${file.name}`);
          p.onReloadDocs();
        });
    }
  }, [p]);

  // Poll processing docs
  useEffect(() => {
    const anyProcessing = p.documents.some((d) => d.status === "processing");
    if (!anyProcessing) return;
    const t = setInterval(() => p.onReloadDocs(), 2500);
    return () => clearInterval(t);
  }, [p.documents, p]);

  const deleteDoc = async (d: DocumentRow) => {
    await supabase.storage.from("documents").remove([d.storage_path]);
    await supabase.from("documents").delete().eq("id", d.id);
    p.onReloadDocs();
  };

  return (
    <aside className="w-80 shrink-0 h-screen bg-sidebar border-r flex flex-col">
      {/* Header */}
      <div className="p-4 border-b flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BookMarked className="w-5 h-5 text-primary" />
          <span className="font-display text-xl font-semibold">Footnote</span>
        </div>
        <Button size="icon" variant="ghost" onClick={p.onSignOut} title="Sign out">
          <LogOut className="w-4 h-4" />
        </Button>
      </div>

      {/* Stacks */}
      <div className="p-4 border-b">
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">The Stacks</h2>
          <span className="font-mono text-[10px] text-muted-foreground">{p.documents.length}</span>
        </div>
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault(); setDragOver(false);
            uploadFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInput.current?.click()}
          className={`border-2 border-dashed rounded-md p-3 text-center cursor-pointer transition ${dragOver ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"}`}
        >
          <Upload className="w-4 h-4 mx-auto text-muted-foreground mb-1" />
          <p className="text-xs text-foreground">Drop a document</p>
          <p className="text-[10px] text-muted-foreground font-mono">PDF · DOCX · TXT · MD · CSV · 20MB</p>
          <input
            ref={fileInput} type="file" accept={ACCEPTED} multiple hidden
            onChange={(e) => e.target.files && uploadFiles(e.target.files)}
          />
        </div>

        {p.documents.length > 0 && (
          <label className="flex items-center gap-2 mt-3 text-xs cursor-pointer">
            <Checkbox checked={allSelected} onCheckedChange={(v) => p.onSelectAll(!!v)} />
            <span className="text-muted-foreground">Search all documents</span>
          </label>
        )}
      </div>

      {/* Documents */}
      <div className="flex-1 overflow-y-auto">
        {p.documents.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground italic">
            The stacks are empty — add a document to begin.
          </div>
        ) : (
          <ul className="p-2 space-y-1">
            {p.documents.map((d) => {
              const k = fileKind(d.filename);
              const checked = allSelected || p.selectedDocs.includes(d.id);
              return (
                <li key={d.id} className="group px-2 py-2 rounded hover:bg-sidebar-accent flex items-start gap-2">
                  <Checkbox
                    className="mt-1"
                    checked={checked}
                    onCheckedChange={() => p.onToggleDoc(d.id)}
                    disabled={d.status !== "ready"}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                      <span className="text-sm truncate">{d.filename}</span>
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span
                        className="font-mono text-[9px] px-1.5 py-0.5 rounded"
                        style={{ background: `oklch(0.9 0.04 ${k.hue})`, color: `oklch(0.35 0.1 ${k.hue})` }}
                      >{k.label}</span>
                      {d.status === "ready" && (
                        <span className="font-mono text-[10px] text-muted-foreground">{d.num_chunks} chunks</span>
                      )}
                      {d.status === "processing" && (
                        <span className="font-mono text-[10px] text-muted-foreground flex items-center gap-1">
                          <Loader2 className="w-3 h-3 animate-spin" /> processing
                        </span>
                      )}
                      {d.status === "error" && (
                        <span className="font-mono text-[10px] text-destructive flex items-center gap-1" title={d.error_message ?? ""}>
                          <AlertCircle className="w-3 h-3" /> error
                        </span>
                      )}
                    </div>
                  </div>
                  <Button
                    size="icon" variant="ghost"
                    className="opacity-0 group-hover:opacity-100 h-7 w-7"
                    onClick={() => deleteDoc(d)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Reading log */}
      <div className="border-t p-4">
        <div className="flex items-center justify-between mb-2">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <MessagesSquare className="w-3.5 h-3.5" /> Reading Log
          </h2>
          <Button size="sm" variant="ghost" className="h-7 px-2" onClick={p.onNewConv}>
            <Plus className="w-3.5 h-3.5 mr-1" /> New
          </Button>
        </div>
        <div className="max-h-56 overflow-y-auto -mx-1">
          {p.conversations.length === 0 ? (
            <p className="text-xs italic text-muted-foreground px-1">No conversations yet.</p>
          ) : (
            <ul className="space-y-0.5">
              {p.conversations.map((c) => (
                <li key={c.id}>
                  <button
                    onClick={() => p.onOpenConv(c.id)}
                    className={`w-full text-left px-2 py-1.5 rounded hover:bg-sidebar-accent transition ${p.activeConvId === c.id ? "bg-sidebar-accent" : ""}`}
                  >
                    <div className="text-xs truncate">{c.title}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">{formatRelative(c.updated_at)}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="pt-3 mt-2 border-t text-[10px] font-mono text-muted-foreground truncate">
          {p.userEmail}
        </div>
      </div>
    </aside>
  );
}

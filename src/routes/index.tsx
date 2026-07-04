import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Stacks } from "@/components/footnote/Stacks";
import { ReadingRoom } from "@/components/footnote/ReadingRoom";
import type { ConversationRow, DocumentRow } from "@/lib/footnote";
import { Toaster } from "@/components/ui/sonner";
import { Loader2 } from "lucide-react";

export const Route = createFileRoute("/")({
  ssr: false,
  component: App,
});

function App() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState("");
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [selectedDocs, setSelectedDocs] = useState<string[]>([]); // empty = all

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) {
        navigate({ to: "/auth" });
      } else {
        setEmail(data.session.user.email ?? "");
        setReady(true);
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, session) => {
      if (!session) navigate({ to: "/auth" });
    });
    return () => sub.subscription.unsubscribe();
  }, [navigate]);

  const reloadDocs = useCallback(async () => {
    const { data } = await supabase.from("documents").select("*").order("uploaded_at", { ascending: false });
    setDocuments((data ?? []) as DocumentRow[]);
  }, []);
  const reloadConvs = useCallback(async () => {
    const { data } = await supabase.from("conversations").select("*").order("updated_at", { ascending: false });
    setConversations((data ?? []) as ConversationRow[]);
  }, []);

  useEffect(() => {
    if (!ready) return;
    reloadDocs();
    reloadConvs();
  }, [ready, reloadDocs, reloadConvs]);

  const newConv = async () => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    const { data, error } = await supabase.from("conversations")
      .insert({ user_id: userData.user.id }).select().single();
    if (error || !data) return;
    setConversations((c) => [data as ConversationRow, ...c]);
    setActiveConvId(data.id);
  };

  const toggleDoc = (id: string) => {
    setSelectedDocs((cur) => {
      if (cur.length === 0) {
        // was "all" → switch to only unchecking this one
        return documents.filter((d) => d.id !== id && d.status === "ready").map((d) => d.id);
      }
      if (cur.includes(id)) {
        const next = cur.filter((x) => x !== id);
        return next.length === documents.filter((d) => d.status === "ready").length ? [] : next;
      }
      const next = [...cur, id];
      if (next.length === documents.filter((d) => d.status === "ready").length) return [];
      return next;
    });
  };

  const setAll = (all: boolean) => {
    setSelectedDocs(all ? [] : documents.filter((d) => d.status === "ready").map((d) => d.id).slice(0, 0));
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate({ to: "/auth" });
  };

  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full overflow-hidden">
      <Toaster richColors position="top-right" />
      <Stacks
        userEmail={email}
        documents={documents}
        conversations={conversations}
        activeConvId={activeConvId}
        selectedDocs={selectedDocs}
        onSelectAll={setAll}
        onToggleDoc={toggleDoc}
        onNewConv={newConv}
        onOpenConv={setActiveConvId}
        onReloadDocs={reloadDocs}
        onReloadConvs={reloadConvs}
        onSignOut={signOut}
      />
      <ReadingRoom
        conversationId={activeConvId}
        docScope={selectedDocs}
        onConversationTouched={reloadConvs}
      />
    </div>
  );
}

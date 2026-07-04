import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { BookMarked } from "lucide-react";

export const Route = createFileRoute("/auth")({
  ssr: false,
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/" });
    });
  }, [navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email, password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        toast.success("Welcome to the reading room.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      navigate({ to: "/" });
    } catch (err: any) {
      toast.error(err.message ?? "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen paper-grain flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 text-primary">
            <BookMarked className="w-7 h-7" />
            <h1 className="font-display text-4xl font-semibold">Footnote</h1>
          </div>
          <p className="mt-3 text-muted-foreground font-serif italic" style={{fontFamily:'var(--font-display)'}}>
            A private reading room for your documents.
          </p>
        </div>
        <div className="bg-card border rounded-lg p-6 shadow-sm">
          <div className="flex gap-1 p-1 bg-muted rounded-md mb-6">
            <button
              type="button"
              className={`flex-1 py-2 text-sm rounded font-medium transition ${mode === "signin" ? "bg-background shadow-sm" : "text-muted-foreground"}`}
              onClick={() => setMode("signin")}
            >Sign in</button>
            <button
              type="button"
              className={`flex-1 py-2 text-sm rounded font-medium transition ${mode === "signup" ? "bg-background shadow-sm" : "text-muted-foreground"}`}
              onClick={() => setMode("signup")}
            >Create account</button>
          </div>
          <form onSubmit={submit} className="space-y-4">
            <div>
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </div>
            <div>
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "signin" ? "current-password" : "new-password"} />
            </div>
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? "..." : mode === "signin" ? "Enter the reading room" : "Create your account"}
            </Button>
          </form>
        </div>
        <p className="text-center text-xs text-muted-foreground mt-6 font-mono">
          Your documents stay private. Answers come only from your sources.
        </p>
      </div>
    </div>
  );
}

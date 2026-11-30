"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { supabase } from "@/lib/supabase";

export default function LoginPage() {
  const { session } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  // Fournisseurs réellement activés dans Supabase : on n'affiche que les boutons qui marchent.
  const [providers, setProviders] = useState<{ github: boolean; google: boolean }>({ github: false, google: false });

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return;
    fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => s && setProviders({ github: !!s.external?.github, google: !!s.external?.google }))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (session) router.replace("/");
  }, [session, router]);

  const redirectTo = typeof window !== "undefined" ? `${window.location.origin}/` : undefined;

  async function oauth(provider: "github" | "google") {
    setError(null);
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo } });
    if (error) setError(`Connexion ${provider === "github" ? "GitHub" : "Google"} indisponible : ${error.message}`);
  }

  async function magicLink(e: React.FormEvent) {
    e.preventDefault();
    setStatus("sending");
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } });
    if (error) {
      setError(
        /rate limit/i.test(error.message)
          ? "Trop de liens envoyés pour le moment (2 par heure). Réessaie dans une heure, et utilise le dernier e-mail reçu."
          : error.message,
      );
      setStatus("idle");
    } else setStatus("sent");
  }

  return (
    <div className="mx-auto grid max-w-4xl overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] md:grid-cols-2">
      <div className="hidden flex-col justify-between bg-gradient-to-br from-brand-600 via-brand-700 to-brand-900 p-10 text-white md:flex">
        <span className="font-mono text-sm opacity-80">{"</> code-explicator"}</span>
        <div>
          <h2 className="text-3xl font-bold leading-tight">Chaque ligne de code, expliquée simplement.</h2>
          <p className="mt-3 opacity-85">Ton historique et tes favoris te suivent sur tous tes appareils.</p>
        </div>
        <pre className="rounded-xl bg-white/10 p-4 font-mono text-xs leading-5">{`for note in notes:\n    total += note   # ← « ajoute la note\n                    #    au total »`}</pre>
      </div>

      <div className="p-8 sm:p-10">
        <h1 className="text-2xl font-bold">Se connecter</h1>
        <p className="mt-1 text-sm muted">Pas de mot de passe à retenir.</p>

        {(providers.github || providers.google) && (
          <div className="mt-6 space-y-3">
            {providers.github && (
              <button onClick={() => oauth("github")} className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border)] py-2.5 font-medium hover:bg-[var(--surface-2)]">
                <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
                  <path d="M12 .5a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17 4.4 18 4.7 18 4.7c.7 1.7.3 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .5z" />
                </svg>
                Continuer avec GitHub
              </button>
            )}
            {providers.google && (
              <button onClick={() => oauth("google")} className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border)] py-2.5 font-medium hover:bg-[var(--surface-2)]">
                <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
                  <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
                  <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
                  <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8z" />
                  <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.8 3.6-4.9 6.7-4.9z" />
                </svg>
                Continuer avec Google
              </button>
            )}
          </div>
        )}

        {providers.github || providers.google ? (
          <div className="my-6 flex items-center gap-3 text-xs muted">
            <span className="h-px flex-1 bg-[var(--border)]" />
            ou par e-mail
            <span className="h-px flex-1 bg-[var(--border)]" />
          </div>
        ) : (
          <div className="mt-6" />
        )}

        {status === "sent" ? (
          <p className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            C'est envoyé ! Ouvre le lien reçu à <strong>{email}</strong> pour te connecter.
          </p>
        ) : (
          <form onSubmit={magicLink} className="space-y-3">
            <label htmlFor="email" className="block text-sm font-medium">
              Adresse e-mail
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="toi@exemple.fr"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-200 dark:focus:ring-brand-900"
            />
            <button disabled={status === "sending"} className="w-full rounded-xl bg-brand-600 py-2.5 font-medium text-white hover:bg-brand-700 disabled:opacity-60">
              {status === "sending" ? "Envoi…" : "Recevoir un lien de connexion"}
            </button>
          </form>
        )}
        {error && <p className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </div>
  );
}

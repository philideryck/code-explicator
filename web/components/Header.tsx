"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useAuth } from "./AuthProvider";
import { ThemeToggle } from "./ThemeToggle";

const NAV = [
  { href: "/", label: "Expliquer" },
  { href: "/historique", label: "Historique" },
];

export function Header() {
  const { session } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  return (
    <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" onClick={() => window.dispatchEvent(new Event("ce:nouveau"))} className="flex items-center gap-2 font-semibold">
          <span className="grid size-8 place-items-center rounded-lg bg-brand-600 font-mono text-sm text-white">{"</>"}</span>
          <span>code-explicator</span>
        </Link>
        {session && (
          <nav className="ml-2 hidden gap-1 sm:flex">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                onClick={() => {
                  if (n.href === "/") window.dispatchEvent(new Event("ce:nouveau"));
                }}
                className={`rounded-lg px-3 py-1.5 text-sm ${
                  pathname === n.href ? "bg-brand-100 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200" : "muted hover:text-[var(--text)]"
                }`}
              >
                {n.label}
              </Link>
            ))}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          {session ? (
            <button
              onClick={async () => {
                await supabase.auth.signOut();
                router.push("/connexion");
              }}
              className="rounded-lg px-3 py-1.5 text-sm muted hover:text-[var(--text)]"
            >
              Se déconnecter
            </button>
          ) : (
            pathname !== "/connexion" && (
              <Link href="/connexion" className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700">
                Se connecter
              </Link>
            )
          )}
        </div>
      </div>
      {session && (
        <nav className="flex gap-1 border-t border-[var(--border)] px-4 py-1.5 sm:hidden">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={`flex-1 rounded-lg py-1.5 text-center text-sm ${pathname === n.href ? "bg-brand-100 text-brand-700 dark:bg-brand-900/50 dark:text-brand-200" : "muted"}`}>
              {n.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}

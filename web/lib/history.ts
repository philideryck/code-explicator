import { supabase } from "./supabase";
import type { Explanation } from "./types";

const COLUMNS = "id,title,language,level,code,summary,lines,tags,is_favorite,share_slug,created_at,structure";

export async function listExplanations(limit = 60): Promise<Explanation[]> {
  const { data, error } = await supabase.from("explanations").select(COLUMNS).order("created_at", { ascending: false }).limit(limit);
  if (error) throw error;
  return data as Explanation[];
}

export async function getExplanation(id: string): Promise<Explanation | null> {
  const { data, error } = await supabase.from("explanations").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data as Explanation | null;
}

export async function getShared(slug: string): Promise<Explanation | null> {
  const { data, error } = await supabase.from("explanations").select(COLUMNS).eq("share_slug", slug).maybeSingle();
  if (error) throw error;
  return data as Explanation | null;
}

export async function updateExplanation(id: string, patch: Partial<Pick<Explanation, "title" | "is_favorite" | "share_slug">>) {
  const { error } = await supabase.from("explanations").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteExplanation(id: string) {
  const { error } = await supabase.from("explanations").delete().eq("id", id);
  if (error) throw error;
}

export function newSlug() {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(bytes, (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
}

// Relais vers le moteur Python : le navigateur appelle /moteur/... sur le site lui-même,
// le serveur Next.js transmet au moteur. Plus aucun réglage CORS n'est nécessaire.
const ENGINE = (process.env.ENGINE_URL || "https://code-explicator-engine.onrender.com").replace(/\/$/, "");

export const dynamic = "force-dynamic";

async function relay(request: Request, { params }: { params: Promise<{ chemin: string[] }> }) {
  const { chemin } = await params;
  const headers = new Headers();
  for (const h of ["content-type", "authorization"]) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  let upstream: Response;
  try {
    upstream = await fetch(`${ENGINE}/${chemin.map(encodeURIComponent).join("/")}`, {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : await request.text(),
      cache: "no-store",
      signal: request.signal,
    });
  } catch {
    return Response.json({ detail: "Moteur injoignable, réessaie dans une minute (il se réveille)." }, { status: 502 });
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  });
}

export { relay as GET, relay as POST };

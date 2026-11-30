// Relais vers le moteur Python : le navigateur appelle /moteur/... sur le site lui-même,
// le serveur Next.js transmet au moteur. Plus aucun réglage CORS n'est nécessaire.
const ENGINE = (process.env.ENGINE_URL || "https://code-explicator-moteur.onrender.com").replace(/\/$/, "");

export const dynamic = "force-dynamic";

async function relay(request: Request, { params }: { params: Promise<{ chemin: string[] }> }) {
  const { chemin } = await params;
  const headers = new Headers();
  for (const h of ["content-type", "authorization"]) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  const body = request.method === "GET" ? undefined : await request.text();
  const url = `${ENGINE}/${chemin.map(encodeURIComponent).join("/")}`;
  // Le moteur gratuit s'endort : Render répond 502/503/504 pendant son réveil (jusqu'à ~1 min).
  const deadline = Date.now() + 90_000;
  let upstream: Response | null = null;
  while (true) {
    try {
      upstream = await fetch(url, { method: request.method, headers, body, cache: "no-store", signal: request.signal });
      if (![502, 503, 504].includes(upstream.status) || Date.now() > deadline) break;
    } catch {
      if (request.signal.aborted || Date.now() > deadline) break;
    }
    await new Promise((r) => setTimeout(r, 4000));
  }
  if (!upstream || [502, 503, 504].includes(upstream.status)) {
    return Response.json(
      { detail: "Le moteur met trop de temps à se réveiller. Réessaie dans une minute." },
      { status: 503 },
    );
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

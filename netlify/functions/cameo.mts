import { getStore } from "@netlify/blobs";

// Cameo course: each trainee code works on ONE device only.
// The first device that enters a code claims it; other devices are refused
// until the owner resets the code from the admin panel.
const HOOK = "https://script.google.com/macros/s/AKfycbyRaK36iO3v2H8EYav7cav-3jMJb8ODf5NdNOsoJB-H3uh7VYFFZ1s-ynOgeNbRe7II/exec";
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 20);
}
async function codeList(req: Request): Promise<{ codes: string[]; off?: string[] }> {
  const r = await fetch(new URL("/data/cameo-codes.json?t=" + Date.now(), req.url));
  return r.json();
}
async function isAdmin(key: string) {
  if (!key) return false;
  try {
    const r = await fetch(HOOK + "?admin=ping&key=" + encodeURIComponent(key) + "&_=" + Date.now());
    const j = await r.json();
    return !!j.ok;
  } catch { return false; }
}

export default async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  let b: any = {};
  try { b = await req.json(); } catch { return json({ ok: false, error: "bad" }, 400); }
  const store = getStore({ name: "cameo", consistency: "strong" });

  if (b.a === "claim") {
    const h = String(b.h || ""), dev = String(b.dev || "");
    if (!/^[0-9a-f]{20}$/.test(h) || dev.length < 8 || dev.length > 64) return json({ ok: false, error: "bad" }, 400);
    const d = await codeList(req);
    const idx = d.codes.indexOf(h);
    if (idx < 0 || (d.off || []).includes(h)) return json({ ok: false, error: "invalid" });
    const rec = { dev, at: new Date().toISOString(), n: idx + 1 };
    const { modified } = await store.setJSON("claim/" + h, rec, { onlyIfNew: true });
    if (modified) return json({ ok: true, first: true });
    const cur: any = await store.get("claim/" + h, { type: "json" });
    if (!cur) { await store.setJSON("claim/" + h, rec); return json({ ok: true, first: true }); }
    if (cur.dev === dev) return json({ ok: true });
    return json({ ok: false, error: "used" });
  }

  if (b.a === "list" || b.a === "reset") {
    if (!(await isAdmin(String(b.key || "")))) return json({ ok: false, error: "denied" }, 403);
    if (b.a === "reset") {
      const code = String(b.code || "").replace(/\D/g, "");
      const h = code.length === 6 ? await sha("assas-cameo:" + code) : String(b.h || "");
      await store.delete("claim/" + h);
      return json({ ok: true, h });
    }
    const d = await codeList(req);
    const { blobs } = await store.list({ prefix: "claim/" });
    const used = [];
    for (const x of blobs) {
      const v: any = await store.get(x.key, { type: "json" });
      if (v) used.push({ n: v.n || d.codes.indexOf(x.key.slice(6)) + 1, at: v.at });
    }
    used.sort((a, b) => a.n - b.n);
    return json({ ok: true, total: d.codes.length, used });
  }
  return json({ ok: false, error: "action" }, 400);
};

export const config = { path: "/api/cameo" };

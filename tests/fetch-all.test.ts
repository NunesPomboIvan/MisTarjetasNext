import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

/** Cliente real de Supabase contra un PostgREST simulado con tope de 1000 filas. */
function clientWith(total: number, failAtOffset?: number) {
  const urls: URL[] = [];
  const fake: typeof fetch = async (input) => {
    const url = new URL(String(input));
    urls.push(url);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 1000), 1000);
    if (offset === failAtOffset) {
      return new Response(JSON.stringify({ message: "falló", code: "X", details: "", hint: "" }), { status: 400 });
    }
    const rows = Array.from({ length: Math.max(0, Math.min(limit, total - offset)) }, (_, i) => ({ id: offset + i }));
    return new Response(JSON.stringify(rows), { status: 200, headers: { "content-type": "application/json" } });
  };
  const client = createClient("http://localhost:1", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fake },
  });
  return { client, urls };
}

describe("fetchAllRows", () => {
  it.each([[0, 1], [999, 1], [1000, 2], [1002, 2], [2500, 3]])(
    "trae las %i filas sin repetir (%i pedidos)",
    async (total, requests) => {
      const { client, urls } = clientWith(total);
      const { data, error } = await fetchAllRows(client.from("expenses").select("*"));
      expect(error).toBeNull();
      expect(data!.map((r) => r.id)).toEqual(Array.from({ length: total }, (_, i) => i));
      expect(urls).toHaveLength(requests);
    }
  );

  it("conserva filtros y orden en cada página, con id como desempate", async () => {
    const { client, urls } = clientWith(1002);
    await fetchAllRows(
      client.from("expenses").select("*").eq("user_id", "u").order("expense_date", { ascending: false })
    );
    for (const url of urls) {
      expect(url.searchParams.get("user_id")).toBe("eq.u");
      expect(url.searchParams.get("order")).toBe("expense_date.desc,id.asc");
    }
  });

  it("si falla una página devuelve el error, no datos incompletos", async () => {
    const { client } = clientWith(1002, 1000);
    const { data, error } = await fetchAllRows(client.from("expenses").select("*"));
    expect(data).toBeNull();
    expect(error?.message).toBe("falló");
  });
});

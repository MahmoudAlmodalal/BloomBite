import { getProduct } from "@/lib/catalog";

export async function POST(request: Request) {
  const origin = process.env.CATALOG_API_BASE_URL;
  const line = await request.json().catch(() => null);
  if (!origin || !line) return Response.json({ error: "invalid" }, { status: 400 });
  const { restaurant_id, item_id, quantity, selections } = line;
  const product = await getProduct(restaurant_id, item_id);
  if (product.status !== "ok") return Response.json({ error: "unavailable" }, { status: 409 });
  const { open, paused, in_stock } = product.data.availability;
  if (!open || paused || !in_stock) return Response.json({ error: "unavailable" }, { status: 409 });

  try {
    const path = `/api/v1/restaurants/${restaurant_id}/products/${item_id}/calculate`;
    const result = await fetch(new URL(path, origin), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quantity, selections }),
      cache: "no-store", signal: AbortSignal.timeout(5000), redirect: "error",
    });
    if (!result.ok) return Response.json({ error: "invalid" }, { status: result.status });
    const { amount, currency } = await result.json();
    return Response.json({ amount, currency });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
}

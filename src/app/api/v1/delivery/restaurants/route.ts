import { getRestaurants } from "@/lib/catalog";

export async function GET() {
  const catalog = await getRestaurants();
  const headers = { "Cache-Control": "no-store" };
  if (catalog.status !== "ok") {
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
  return Response.json({ items: catalog.data.map(({ id, name }) => ({ id, name })) }, { headers });
}

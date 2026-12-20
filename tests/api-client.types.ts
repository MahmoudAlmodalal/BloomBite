// Compile these consumer examples with tsc --noEmit. No HTTP requests run.
import type { Client } from "openapi-fetch";
import type { paths } from "../src/lib/api.generated";

export async function checkSession(client: Client<paths>) {
  const { data } = await client.GET("/auth/session");
  if (data) {
    const grant: number | null = data.grant_id;
    const restaurant: string | null = data.grants[0].restaurant_id;
    // @ts-expect-error A user can be signed in without an active workspace.
    const selected: number = data.grant_id;
    return { grant, restaurant, selected };
  }
}

export async function checkCalculation(client: Client<paths>, restaurant_id: string, item_id: string) {
  const { data, error } = await client.POST("/restaurants/{restaurant_id}/products/{item_id}/calculate", {
    params: { path: { restaurant_id, item_id } },
    body: { quantity: 2, selections: [] },
  });
  if (error) {
    const code: string = error.error.code;
    const requestId: string = error.error.request_id;
    return { code, requestId };
  }
  const price: { amount: string; currency: string } = data;
  return price;
}

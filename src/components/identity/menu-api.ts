import createClient from "openapi-fetch";
import type { components, paths } from "@/lib/api.generated";
import { RequestError } from "./api";

export type WorkspaceMenuDraft = components["schemas"]["WorkspaceMenuDraft"];
export type WorkspaceMenuSection = components["schemas"]["WorkspaceMenuSection"];
export type WorkspaceMenuSectionInput = components["schemas"]["WorkspaceMenuSectionInput"];
export type WorkspaceMenuItem = components["schemas"]["WorkspaceMenuItem"];
export type WorkspaceMenuItemInput = components["schemas"]["WorkspaceMenuItemInput"];
export type WorkspaceMenuSaveRequest = components["schemas"]["WorkspaceMenuSaveRequest"];
export type WorkspaceMenuPublishRequest = components["schemas"]["WorkspaceMenuPublishRequest"];
export type WorkspaceStockItem = components["schemas"]["WorkspaceStockItem"];
export type WorkspaceStockResponse = components["schemas"]["WorkspaceStockResponse"];
export type WorkspaceStockUpdateRequest = components["schemas"]["WorkspaceStockUpdateRequest"];
export type WorkspaceHoursWindow = components["schemas"]["WorkspaceHoursWindow"];
export type WorkspaceHoursResponse = components["schemas"]["WorkspaceHoursResponse"];
export type WorkspaceHoursUpdateRequest = components["schemas"]["WorkspaceHoursUpdateRequest"];
export type WorkspacePauseResponse = components["schemas"]["WorkspacePauseResponse"];
export type WorkspacePauseUpdateRequest = components["schemas"]["WorkspacePauseUpdateRequest"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

function toRequestError(status: number, error: unknown): RequestError {
  const details =
    error && typeof error === "object" ? (error as Record<string, unknown>) : undefined;
  const code = details && typeof details.error === "string" ? details.error : "failed";
  return new RequestError(status, code, details);
}

function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (!result.response.ok) {
    throw toRequestError(result.response.status, result.error);
  }
  if (result.data === undefined) {
    throw new Error("Unexpected response");
  }
  return result.data;
}

async function fetchCsrfToken(signal?: AbortSignal): Promise<string> {
  const response = await fetch("/api/v1/auth/csrf", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const payload = (await response.json().catch(() => null)) as {
    csrfToken?: unknown;
    error?: unknown;
  } | null;
  if (!response.ok) {
    throw toRequestError(response.status, payload);
  }
  if (!payload || typeof payload.csrfToken !== "string" || !payload.csrfToken) {
    throw new Error("Unexpected response");
  }
  return payload.csrfToken;
}

export function workspaceMenuPhotoUrl(grantId: number, itemId: string): string {
  const params = new URLSearchParams({ grant_id: String(grantId), item_id: itemId });
  return `/api/v1/workspace/menu/photo?${params.toString()}`;
}

export async function readWorkspaceMenu(
  grantId: number,
  userId: number,
  signal?: AbortSignal,
): Promise<WorkspaceMenuDraft> {
  return unwrap(
    await client.GET("/workspace/menu", {
      params: {
        header: { "X-Identity-ID": userId },
        query: { grant_id: grantId },
      },
      signal,
    }),
  );
}

export async function saveWorkspaceMenu(
  body: WorkspaceMenuSaveRequest,
  userId: number,
  signal?: AbortSignal,
): Promise<WorkspaceMenuDraft> {
  const csrfToken = await fetchCsrfToken(signal);
  return unwrap(
    await client.POST("/workspace/menu", {
      params: {
        header: {
          "X-Identity-ID": userId,
          "X-CSRFToken": csrfToken,
        },
      },
      body,
      signal,
    }),
  );
}

export async function publishWorkspaceMenu(
  body: WorkspaceMenuPublishRequest,
  userId: number,
  signal?: AbortSignal,
): Promise<WorkspaceMenuDraft> {
  const csrfToken = await fetchCsrfToken(signal);
  return unwrap(
    await client.POST("/workspace/menu/publish", {
      params: {
        header: {
          "X-Identity-ID": userId,
          "X-CSRFToken": csrfToken,
        },
      },
      body,
      signal,
    }),
  );
}

export async function uploadWorkspaceMenuPhoto(
  input: { grant_id: number; revision: number; item_id: string; photo: File },
  userId: number,
  signal?: AbortSignal,
): Promise<WorkspaceMenuDraft> {
  const csrfToken = await fetchCsrfToken(signal);
  const form = new FormData();
  form.set("grant_id", String(input.grant_id));
  form.set("revision", String(input.revision));
  form.set("item_id", input.item_id);
  form.set("photo", input.photo);
  return unwrap(
    await client.POST("/workspace/menu/photo", {
      params: {
        header: {
          "X-Identity-ID": userId,
          "X-CSRFToken": csrfToken,
        },
      },
      body: form as unknown as components["schemas"]["WorkspaceMenuPhotoRequest"],
      signal,
    }),
  );
}

export async function readWorkspaceStock(
  grantId: number,
  userId: number,
  signal?: AbortSignal,
): Promise<WorkspaceStockResponse> {
  return unwrap(
    await client.GET("/workspace/stock", {
      params: {
        header: { "X-Identity-ID": userId },
        query: { grant_id: grantId },
      },
      signal,
    }),
  );
}

export async function updateWorkspaceStock(
  body: WorkspaceStockUpdateRequest,
  userId: number,
  signal?: AbortSignal,
): Promise<WorkspaceStockResponse> {
  const csrfToken = await fetchCsrfToken(signal);
  return unwrap(
    await client.POST("/workspace/stock", {
      params: {
        header: {
          "X-Identity-ID": userId,
          "X-CSRFToken": csrfToken,
        },
      },
      body,
      signal,
    }),
  );
}

export async function readWorkspaceHours(
  grantId: number,
  userId: number,
  signal?: AbortSignal,
): Promise<WorkspaceHoursResponse> {
  return unwrap(
    await client.GET("/workspace/hours", {
      params: {
        header: { "X-Identity-ID": userId },
        query: { grant_id: grantId },
      },
      signal,
    }),
  );
}

export async function updateWorkspaceHours(
  body: WorkspaceHoursUpdateRequest,
  userId: number,
  signal?: AbortSignal,
): Promise<WorkspaceHoursResponse> {
  const csrfToken = await fetchCsrfToken(signal);
  return unwrap(
    await client.POST("/workspace/hours", {
      params: {
        header: {
          "X-Identity-ID": userId,
          "X-CSRFToken": csrfToken,
        },
      },
      body,
      signal,
    }),
  );
}

export async function readWorkspacePause(
  grantId: number,
  userId: number,
  signal?: AbortSignal,
): Promise<WorkspacePauseResponse> {
  return unwrap(
    await client.GET("/workspace/pause", {
      params: {
        header: { "X-Identity-ID": userId },
        query: { grant_id: grantId },
      },
      signal,
    }),
  );
}

export async function updateWorkspacePause(
  body: WorkspacePauseUpdateRequest,
  userId: number,
  signal?: AbortSignal,
): Promise<WorkspacePauseResponse> {
  const csrfToken = await fetchCsrfToken(signal);
  return unwrap(
    await client.POST("/workspace/pause", {
      params: {
        header: {
          "X-Identity-ID": userId,
          "X-CSRFToken": csrfToken,
        },
      },
      body,
      signal,
    }),
  );
}

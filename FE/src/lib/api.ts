// FE/src/lib/api.ts
export type ApiFieldError = { path: string; message: string };

export class ApiError extends Error {
  status: number;
  code?: string;
  requestId?: string;
  details?: ApiFieldError[];
  constructor(status: number, message: string, code?: string, requestId?: string, details?: ApiFieldError[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

// Format error backend: { error: { code, message, details? }, requestId }.
// Tetap menerima format lama { error: "pesan" } supaya aman selama transisi.
export function errorMessage(data: unknown, fallback: string): string {
  const error = (data as { error?: unknown } | null)?.error;
  if (typeof error === "string") return error;
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" ? message : fallback;
}

function errorCode(data: unknown): string | undefined {
  const code = ((data as { error?: { code?: unknown } } | null)?.error)?.code;
  return typeof code === "string" ? code : undefined;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`/api/backend${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
  });

  if (!res.ok) {
    // 401 dari /api/backend/*: sesi tidak sah (mis. idle di server) -> logout bersama, dijaga satu kali. Hanya di sini
    // (bukan /api/auth/*), dan hanya di browser.
    if (res.status === 401 && typeof window !== "undefined") {
      void import("@/lib/sessionLogout").then((m) => m.logoutFromServerSignal());
    }
    const data = await res.json().catch(() => null);
    throw new ApiError(
      res.status,
      errorMessage(data, `Request gagal (${res.status})`),
      errorCode(data),
      (data as { requestId?: string } | null)?.requestId,
      (data as { error?: { details?: ApiFieldError[] } } | null)?.error?.details,
    );
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};
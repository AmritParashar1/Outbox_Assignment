import { ApiError } from "./api-error";
import { demoFetch } from "./demo-api";

export { ApiError };

export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

export const API_URL = DEMO_MODE
  ? ""
  : (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  if (DEMO_MODE) {
    return demoFetch<T>(path, options);
  }

  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers,
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      0,
      "Cannot reach the API server. Is the backend running on port 4000?",
    );
  }

  if (!response.ok) {
    let message = response.statusText || "Request failed";
    try {
      const data = (await response.json()) as {
        error?: string;
        message?: string;
        issues?: Record<string, string[]>;
      };
      if (data.error) message = data.error;
      if (data.issues) {
        const firstIssue = Object.values(data.issues)[0]?.[0];
        if (firstIssue) message = firstIssue;
      }
    } catch {
      /* keep status text */
    }
    throw new ApiError(response.status, message);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

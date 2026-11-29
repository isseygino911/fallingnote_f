/** Where the backend is: empty when it serves this site or sits behind the same address. No trailing slash. */
export const API_URL: string = import.meta.env.VITE_API_URL ?? '';

/** The address of an API path such as `/api/songs`. Every request goes through here. */
export const apiUrl = (path: string, base = API_URL) => `${base}${path}`;

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function request(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(apiUrl(path), init);
  if (!res.ok) {
    const body: { error?: string } | null = await res.json().catch(() => null);
    throw new HttpError(res.status, body?.error ?? `Request failed (${res.status})`);
  }
  return res;
}

export const requestJson = <T>(path: string, init?: RequestInit): Promise<T> =>
  request(path, init).then((res) => res.json());

/** The options of a request that sends `body` as JSON. */
export function json(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

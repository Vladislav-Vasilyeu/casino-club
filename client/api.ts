import type { Profile } from "../shared/types";
import { io } from "socket.io-client";
let sessionToken = "";
export const socket = io({
  autoConnect: false,
  path: "/api/socket",
  transports: ["websocket"],
  auth: (cb) => cb({ token: sessionToken }),
});
export function setSession(token: string) {
  sessionToken = token;
}
export async function api<T>(url: string, body?: unknown): Promise<T> {
  const options: RequestInit = {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
    },
    ...(body === undefined
      ? {}
      : { method: "POST", body: JSON.stringify(body) }),
  };
  let response: Response;
  try {
    response = await fetch(`/api${url}`, options);
  } catch {
    response = await fetch(`/api${url}`, options);
  }
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error ?? "Не удалось выполнить запрос");
  return data as T;
}
export const uid = () => crypto.randomUUID();
export const fmt = (n: number) => new Intl.NumberFormat("ru-RU").format(n);
export type Update = (p: Profile) => void;
export function pokerCommand<T>(payload: unknown): Promise<T> {
  if (!socket.connected) return api<T>("/poker", payload);
  return new Promise((resolve, reject) => {
    socket
      .timeout(8000)
      .emit(
        "poker:command",
        payload,
        (err: Error | null, result: { data: T; error?: string }) => {
          if (err) {
            api<T>("/poker", payload).then(resolve, reject);
            return;
          }
          if (result.error) reject(new Error(result.error));
          else resolve(result.data);
        },
      );
  });
}

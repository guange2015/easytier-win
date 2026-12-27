import type { Credentials } from "./network";

export function encodeProfile(form: Credentials, remember: boolean) {
  return JSON.stringify({
    name: form.name.trim(),
    endpoint: form.endpoint.trim(),
    ipv4: form.ipv4?.trim() ?? "",
    secret: remember ? form.secret : undefined,
  }, null, 2);
}

export function decodeProfile(text: string): Credentials {
  const p = JSON.parse(text);
  if (typeof p?.name !== "string" || typeof p.endpoint !== "string" ||
      typeof (p.ipv4 ?? "") !== "string" || typeof (p.secret ?? "") !== "string")
    throw new Error("Invalid connection profile");
  return { name: p.name, endpoint: p.endpoint, ipv4: p.ipv4 ?? "", secret: p.secret ?? "" };
}

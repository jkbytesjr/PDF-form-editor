const SAFE = /^(https?:\/\/[^\s/]+|mailto:[^\s@]+@[^\s@]+|tel:\+?[\d\s()-]+)/i;

/** Web, email and phone links only: never javascript:, file: and the like. */
export function safeUrl(url: string | undefined): string | null {
  const trimmed = (url ?? "").trim();
  return SAFE.test(trimmed) ? trimmed : null;
}

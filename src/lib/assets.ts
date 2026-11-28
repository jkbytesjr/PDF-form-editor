/** Prefix for static files when hosted below a domain root (see next.config.ts). */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export async function fetchFont(file: string): Promise<Uint8Array> {
  const response = await fetch(`${BASE_PATH}/fonts/${file}`);
  if (!response.ok) throw new Error(`Could not load the font ${file}.`);
  return new Uint8Array(await response.arrayBuffer());
}

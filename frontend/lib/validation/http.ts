import { NextResponse } from 'next/server';
import type { z } from 'zod';

export type Parsed<T> = { ok: true; data: T } | { ok: false; response: NextResponse };

export function jsonError(message: string, status = 400): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export function parse<S extends z.ZodTypeAny>(schema: S, input: unknown): Parsed<z.infer<S>> {
  const result = schema.safeParse(input);
  if (!result.success) {
    return { ok: false, response: jsonError(result.error.issues[0].message) };
  }
  return { ok: true, data: result.data };
}

export function parseQuery<S extends z.ZodTypeAny>(
  searchParams: URLSearchParams,
  schema: S,
): Parsed<z.infer<S>> {
  return parse(schema, Object.fromEntries(searchParams.entries()));
}

export async function parseJson<S extends z.ZodTypeAny>(
  req: Request,
  schema: S,
): Promise<Parsed<z.infer<S>>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return { ok: false, response: jsonError('Invalid JSON body') };
  }
  return parse(schema, body);
}

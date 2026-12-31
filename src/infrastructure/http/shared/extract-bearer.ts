import type { Request } from 'express';

/** Jeton de l'en-tête `Authorization: Bearer …`, ou null s'il est absent ou vide. */
export function extractBearer(request: Request): string | null {
  const authorization = request.headers['authorization'];
  if (!authorization || !authorization.startsWith('Bearer ')) return null;
  const token = authorization.slice(7).trim();
  return token || null;
}

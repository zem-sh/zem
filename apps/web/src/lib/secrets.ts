/**
 * Secrets the client holds: per-server bearer tokens.
 *
 * Only a browser page that no `zem-web` served keeps them here, in web storage
 * — same keys as before, no migration, and the browser keeps them inside its
 * own sandbox. A page served by the host never stores tokens: the host holds
 * them and adds the credential to every request it forwards.
 */

const SECRET_PREFIX = 'zem-secret:'

export function serverTokenKey(serverId: string): string {
  return `server-token:${serverId}`
}

export async function secureStore(key: string, value: string): Promise<void> {
  localStorage.setItem(SECRET_PREFIX + key, value)
}

export async function secureLoad(key: string): Promise<string | null> {
  return localStorage.getItem(SECRET_PREFIX + key)
}

export async function secureDelete(key: string): Promise<void> {
  localStorage.removeItem(SECRET_PREFIX + key)
}

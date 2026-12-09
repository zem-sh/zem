/**
 * Regenerate `openapi.json` from a running Zem server.
 *
 * Usage: start the server, then:
 *   node ./scripts/gen-openapi.ts [url]
 *
 * Defaults to http://127.0.0.1:50051/api-docs/openapi.json. The route is
 * reachable without a credential from the server's own machine, so running this
 * locally needs nothing. Against a remote server, pass a bearer token:
 *   ZEM_SPEC_TOKEN=zem_… node ./scripts/gen-openapi.ts https://host.ts.net
 *
 * The server's raw spec lacks a top-level `tags` array and a `servers` entry,
 * which fumadocs-openapi needs to group and render the reference, so this
 * script enriches them before writing.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:50051/api-docs/openapi.json';
// Only needed for a remote server; a local one authenticates the socket itself.
const token = process.env.ZEM_SPEC_TOKEN;

const TAG_DESCRIPTIONS: Record<string, string> = {
  addons: 'Install, configure and drive server-side addons.',
  admin: 'Administration — users, tokens, pairing, database and remote access.',
  auth: 'Pairing, logout, whoami and WebSocket tokens.',
  client: 'Client focus and activity reporting.',
  collections: 'Pane groups and membership rules.',
  environments: 'Per-session environment management.',
  info: 'Pre-auth server discovery.',
  layout: 'Tiling layout engine — panes, columns, focus and drag-and-drop.',
  notifications: 'Server-pushed notifications, scoped by type or user.',
  panes: 'Pane lifecycle, metadata and collections.',
  presets: 'Shareable TOML presets for sessions, tabs and panes.',
  sessions: 'Sessions and their working directories.',
  tabs: 'Named tab layouts within a session.',
  tasks: 'Named tasks, run history and live output.',
  user: "The caller's own record.",
  variables: 'Server-side variables and resolution.',
};

async function main() {
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status} ${res.statusText}`);
  const doc = (await res.json()) as Record<string, unknown> & {
    paths?: Record<string, Record<string, { tags?: string[] }>>;
  };

  // Collect tags used by operations, in first-use order.
  const used: string[] = [];
  for (const item of Object.values(doc.paths ?? {})) {
    for (const op of Object.values(item)) {
      for (const t of op.tags ?? []) if (!used.includes(t)) used.push(t);
    }
  }

  doc.tags = used.map((t) => ({ name: t, description: TAG_DESCRIPTIONS[t] ?? '' }));
  doc.servers = [{ url: 'http://127.0.0.1:50051', description: 'Local Zem server (default)' }];

  const out = path.resolve('openapi.json');
  await writeFile(out, JSON.stringify(doc, null, 2) + '\n');
  console.log(`Wrote ${out} (${used.length} tags)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

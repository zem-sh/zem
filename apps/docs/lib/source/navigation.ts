export function getSection(path: string | undefined) {
  if (!path) return 'server';
  const [dir] = path.split('/', 1);
  if (!dir) return 'server';
  return (
    {
      server: 'server',
      cli: 'cli',
      web: 'web',
      desktop: 'desktop',
      api: 'api',
    }[dir] ?? 'server'
  );
}

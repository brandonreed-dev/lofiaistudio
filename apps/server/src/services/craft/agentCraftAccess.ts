/**
 * Intersect the ready Craft apps with the agent's allow-list.
 *
 * `undefined` keeps the legacy behaviour — an agent saved before per-agent access existed still
 * sees every ready app. An empty array is a deliberate "none". The registry has already filtered
 * out disabled and disconnected apps, so this only applies the agent's own grant.
 */
export function craftAppsForAgent<T extends { id: string }>(apps: T[], craftAppIds?: string[]): T[] {
  if (craftAppIds === undefined) return apps;
  const allowed = new Set(craftAppIds);
  return apps.filter((app) => allowed.has(app.id));
}

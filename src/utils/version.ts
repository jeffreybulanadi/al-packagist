/**
 * Shared version comparison utilities.
 * Avoids duplicating version logic across NuGetService, SidebarProvider, and BCArtifactsService.
 */

/**
 * Compare two dotted version strings (e.g. "26.1.2.3" vs "26.2.0.0").
 * Returns negative if a < b, zero if equal, positive if a > b.
 */
export function compareVersions(a: string, b: string): number {
  const av = a.split('.').map(Number);
  const bv = b.split('.').map(Number);
  for (let i = 0; i < Math.max(av.length, bv.length); i++) {
    const diff = (av[i] ?? 0) - (bv[i] ?? 0);
    if (diff !== 0) { return diff; }
  }
  return 0;
}

/**
 * Returns true if version `candidate` is strictly newer than `baseline`.
 */
export function isNewerVersion(candidate: string, baseline: string): boolean {
  return compareVersions(candidate, baseline) > 0;
}

/**
 * Windows path casing helpers.
 *
 * Vitest resolves test files to `file://` URLs and matches them against the
 * modules its workers loaded, so `c:\…` and `C:\…` are *different* modules. On
 * this setup `cmd.exe`/npm hand over lower-case drive letters (`c:\…`) while
 * bash/`npx` and Node's own `import.meta.url` can disagree with each other —
 * mixing the two makes every suite fail with:
 *
 *   Error: Vitest failed to find the runner.
 *   TypeError: Cannot read properties of undefined (reading 'config')
 *
 * Normalising the drive letter to upper case on every path we hand to vitest
 * (working directory *and* entry point) keeps the URLs consistent. No-op
 * elsewhere than Windows.
 */
export function normalizeDriveLetter(path) {
  if (process.platform !== 'win32' || typeof path !== 'string') return path;
  return path.replace(/^([a-z]):/, (_match, drive) => `${drive.toUpperCase()}:`);
}

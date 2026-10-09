import { logDestination, logger, setLogLevel, type LogLevel } from '../services/logger.js';

/**
 * Capture the server's log output for one test.
 *
 * The suite runs with logging silent (see `services/logger.ts`), so a test that wants
 * to assert on a diagnostic raises the level and redirects the shared destination for
 * the duration. Call `restore()` — leaving the redirection in place would swallow the
 * runner's own output.
 */
export function captureLogs(level: LogLevel = 'warn') {
  const previousLevel = logger.level as LogLevel;
  const previousWrite = logDestination.write;
  setLogLevel(level);

  const chunks: string[] = [];
  logDestination.write = (line: string) => void chunks.push(line);

  return {
    /** Everything logged since the capture started, as raw JSON lines. */
    text: () => chunks.join(''),
    /** Parsed entries, for asserting on fields rather than on text. */
    entries: () =>
      chunks
        .join('')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
    /**
     * The `msg` of every entry, joined.
     *
     * The assertion-friendly view: `text()` is the raw stream, where a message
     * containing quotes appears JSON-escaped.
     */
    messages: () =>
      chunks
        .join('')
        .split('\n')
        .filter(Boolean)
        .map((line) => String((JSON.parse(line) as { msg?: unknown }).msg ?? ''))
        .join('\n'),
    restore: () => {
      logDestination.write = previousWrite;
      setLogLevel(previousLevel);
    },
  };
}

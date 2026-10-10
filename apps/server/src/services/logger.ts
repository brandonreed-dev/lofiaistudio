import pino, { type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { isTestEnv } from '../config.js';

/**
 * Structured logging.
 *
 * Replaces the `console.*` + `[Component]` prefix convention: every line is JSON
 * carrying a `component` field, so `component:llama-cpp` filters as well as a grep
 * used to and the shape is stable enough to ship to a collector later.
 *
 * Two rules are encoded here, both about what must *not* be logged:
 * - request logs carry **no headers and no query string** — the launch token travels
 *   in a header and the session bearer in `?token=`, so pino-http's default
 *   serializers would write both to disk;
 * - known credential field names are censored wherever they appear in a logged
 *   object, at the top level and one or two levels down.
 *
 * Request bodies are never logged at all.
 */

export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal' | 'silent';

export interface RootLoggerOptions {
  /** Overrides `LOG_LEVEL` and the default. */
  level?: LogLevel;
  /** Where lines are written; stdout by default. Lets tests capture output. */
  destination?: pino.DestinationStream;
}

/** Replacement text for censored fields; exported so tests can assert on it. */
export const REDACTED = '[redacted]';

const LEVELS: readonly LogLevel[] = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'];

/**
 * Field names that must never reach a log line.
 *
 * `pino`'s redaction matches fixed paths, so each name is listed at the top level
 * and under one and two levels of nesting. Anything deeper — or anything inside a
 * request body — is covered by simply not logging it.
 */
const SECRET_PATHS = [
  'password',
  'currentPassword',
  'newPassword',
  'passwordHash',
  'token',
  'tokenHash',
  'launchToken',
  'accessToken',
  'refreshToken',
  'apiKey',
  'clientSecret',
  'authorization',
  'cookie',
  'set-cookie',
  'x-lofi-studio-token',
].flatMap((key) => [key, `*.${key}`, `*.*.${key}`]);

/** `LOG_LEVEL` when valid, otherwise `silent` under test and `info` everywhere else. */
function resolveLevel(): LogLevel {
  const configured = process.env.LOG_LEVEL?.trim().toLowerCase();
  if (configured && (LEVELS as readonly string[]).includes(configured)) return configured as LogLevel;
  return isTestEnv ? 'silent' : 'info';
}

/**
 * Build a root logger.
 *
 * Exported as a factory so a test can capture output through its own destination
 * while still exercising the real redaction rules.
 */
export function createRootLogger(options: RootLoggerOptions = {}): Logger {
  // The destination is pino's *second* argument — there is no `destination` option
  // key, and passing one inside the options object is silently ignored.
  return pino(
    {
      level: options.level ?? resolveLevel(),
      redact: { paths: SECRET_PATHS, censor: REDACTED },
      // ISO strings rather than epoch milliseconds: these logs get read by people.
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    options.destination,
  );
}

/**
 * Destination for every line this process logs.
 *
 * A wrapper rather than pino's default on purpose: the default writes straight to
 * file descriptor 1, so nothing in-process — a test asserting on a diagnostic, or a
 * future in-app log viewer — can observe the output.
 */
export const logDestination: pino.DestinationStream = {
  write: (line: string) => void process.stdout.write(line),
};

export const logger: Logger = createRootLogger({ destination: logDestination });

/**
 * Change the shared logger's level at runtime.
 *
 * Children inherit the root's level, so one call covers every component. Exists so a
 * test can raise the level above the silent default (see `test-utils/logCapture.ts`);
 * a "verbose logging" setting would use the same entry point.
 */
export function setLogLevel(level: LogLevel): void {
  logger.level = level;
  for (const componentLogger of componentLoggers) componentLogger.level = level;
}

/**
 * Component loggers created so far.
 *
 * pino copies the parent's level when a child is created, so raising the level later
 * has to reach the children explicitly. The list is one entry per module that logs.
 */
const componentLoggers: Logger[] = [];

/**
 * Logger for one module.
 *
 * The component field replaces the old `[Component]` message prefix, so a message
 * reads the same in the terminal and filters properly as data.
 */
export function createLogger(component: string): Logger {
  const child = logger.child({ component });
  componentLoggers.push(child);
  return child;
}

/**
 * Path of a request, without the query string (see the note at the top).
 *
 * `originalUrl` is preferred over `url`: Express rewrites `url` while routing, so a
 * request to `/api/auth/login` would otherwise be logged as `/login` in the message
 * while the serializer reported the full path.
 */
function pathOf(req: { url?: string | undefined; originalUrl?: string | undefined }): string {
  return (req.originalUrl ?? req.url ?? '').split('?')[0] ?? '';
}

/**
 * HTTP request logger for `app.use(...)`.
 *
 * Logs method, path and status only. `/health` is skipped because a supervisor
 * polling it would otherwise be the loudest thing in the log.
 */
export function httpLogger(instance: Logger = logger) {
  return pinoHttp({
    logger: instance,
    autoLogging: { ignore: (req) => pathOf(req) === '/health' },
    customLogLevel: (_req, res, error) => {
      if (error || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
    customSuccessMessage: (req, res) => `${req.method ?? '?'} ${pathOf(req)} → ${res.statusCode}`,
    customErrorMessage: (req, res) => `${req.method ?? '?'} ${pathOf(req)} → ${res.statusCode} (failed)`,
    serializers: {
      req: (req) => ({ method: req.method, path: pathOf(req), remoteAddress: req.remoteAddress }),
      res: (res) => ({ statusCode: res.statusCode }),
      err: pino.stdSerializers.err,
    },
  });
}

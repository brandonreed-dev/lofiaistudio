import type {
  Modality,
  Model,
  RuntimeEvent,
  RuntimeServiceId,
  RuntimeServiceKind,
  RuntimeType,
  SupervisorServiceStatus,
} from '@lofiaistudio/shared';

/** The three tabs of the Servers panel. */
export type ServersTab = 'runtimes' | 'dependencies' | 'activity';

/** The four tabs of a service's lightbox. */
export type ServerLightboxTab = 'overview' | 'models' | 'logs' | 'configure';

/**
 * A row's derived state.
 *
 * Deliberately not `connected`: a service can be *reachable* and still be
 * `unconfigured` (the generic adapter with no endpoint), and a process can be `starting`
 * while its probe has not answered yet. Collapsing those into a boolean is what makes a
 * panel lie about what it knows.
 */
export type ServerStatus = 'online' | 'starting' | 'stopping' | 'crashed' | 'offline' | 'unconfigured';

export interface ServerFilters {
  status: 'all' | 'online' | 'offline' | 'attention';
  kind: 'all' | RuntimeServiceKind;
  search: string;
}

/** What a service can honestly be asked to do. Derived from the service table. */
export interface ServerCapabilities {
  /** Studio may launch and stop this process. */
  supervised: boolean;
  /** It has fields worth editing (an endpoint, a command). */
  configurable: boolean;
  /** It has an endpoint to probe. */
  probeable: boolean;
  /** Its models can be listed. */
  listsModels: boolean;
}

/**
 * One service, joined with everything the panel knows about it.
 *
 * The join is the whole point: `/api/runtimes` answers *health* per adapter,
 * `/api/runtimes/supervisor` answers *process state* per service, `/api/providers` answers
 * *capabilities*, the metrics payload answers *what it served*, and the recorded events
 * answer *what happened*. Five reads, one row.
 */
export interface ServerRow {
  service: RuntimeServiceId;
  label: string;
  kind: RuntimeServiceKind;
  adapters: RuntimeType[];
  /** Every modality the service advertises, from `/api/providers`. */
  modalities: Modality[];
  status: ServerStatus;
  /** Process state, when supervision is available at all. */
  process: SupervisorServiceStatus | undefined;
  /** The endpoint the adapters report, or `''` when the service has none. */
  endpoint: string;
  version?: string;
  models: Model[];
  /** Models the runtime reports as loaded. */
  loadedCount: number;
  /** VRAM the runtime reports for itself (only ComfyUI does). */
  vramUsage?: number;
  vramTotal?: number;
  /** Requests this service served in the metrics window. */
  requests: number;
  /** Request-weighted mean latency, or `null` when nothing reported one. */
  avgLatencyMs: number | null;
  errors: number;
  /** The newest recorded transition for this service. */
  lastEvent?: RuntimeEvent;
  capabilities: ServerCapabilities;
}

/** One KPI card, with the coverage rule that makes its figure honest. */
export interface ServerKpi {
  id: string;
  label: string;
  value: string;
  /** How much of the data the figure covers, e.g. "reported by 2 of 5 services". */
  caption?: string;
  tone: 'accent' | 'green' | 'blue' | 'amber' | 'red' | 'purple';
}

/** Two services pointed at the same address. */
export interface ServerConflict {
  url: string;
  services: { service: RuntimeServiceId; label: string }[];
}

/** One modality, and what the app is pointed at for it. */
export interface ServerDependency {
  modality: Modality;
  /** The provider selected for this modality (`modelStore`), or `null`. */
  provider: string | null;
  /** The service that provider belongs to, when it is a local runtime. */
  service?: RuntimeServiceId;
  /** That service's row, when it exists. */
  row?: ServerRow;
  /** True when the selected provider's service is not online. */
  broken: boolean;
}

/** An offline service and what it takes down with it. */
export interface ServerImpact {
  service: RuntimeServiceId;
  label: string;
  status: ServerStatus;
  /** The modalities that lose their provider because this service is not online. */
  modalities: Modality[];
}

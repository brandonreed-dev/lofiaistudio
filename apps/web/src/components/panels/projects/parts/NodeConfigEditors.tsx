import type { Node } from '@xyflow/react';
import type {
  ProjectNodeType,
  EnvironmentConfig,
  ContainerConfig,
  RepoConfig,
  DatabaseConfig,
  VectorStoreConfig,
  ServiceConfig,
  WorkflowRefConfig,
  AgentRefConfig,
  DeploymentConfig,
  EndpointConfig,
  SecretsConfig,
} from '@lofiaistudio/shared';
import { Field } from '@/components/ui/field';

interface NodeConfigEditorProps {
  nodeType?: ProjectNodeType;
  nodeConfig?: Record<string, unknown>;
  updateConfig: (key: string, value: unknown) => void;
  removeConfigKey: (key: string) => void;
  selectedNode: Node | null;
  onNodesChange: React.Dispatch<React.SetStateAction<Node[]>>;
  agents: { id: string; name: string }[];
  workflows: { id: string; name: string }[];
}

export function NodeConfigEditor({
  nodeType,
  nodeConfig,
  updateConfig,
  removeConfigKey,
  selectedNode,
  onNodesChange,
  agents,
  workflows,
}: NodeConfigEditorProps) {
  if (!nodeType) return null;

  if (nodeType.startsWith('environment.')) {
    const config = (nodeConfig ?? {}) as EnvironmentConfig;
    return (
      <>
        <Field label="URL / Endpoint">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.url ?? ''}
            onChange={(e) => updateConfig('url', e.target.value)}
            placeholder="e.g. https://dev.example.com"
          />
        </Field>
        <Field label="Description">
          <textarea
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            rows={2}
            value={config.description ?? ''}
            onChange={(e) => updateConfig('description', e.target.value)}
            placeholder="What is this environment for?"
          />
        </Field>
        <Field label="Variables (JSON)">
          <textarea
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
            rows={4}
            value={JSON.stringify(config.variables ?? {}, null, 2)}
            onChange={(e) => {
              try {
                updateConfig('variables', JSON.parse(e.target.value || '{}'));
              } catch {
                /* ignore */
              }
            }}
          />
        </Field>
        <Field label="Resource Limits">
          <div className="flex gap-1">
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors flex-1"
              placeholder="CPU"
              value={config.resourceLimits?.cpu ?? ''}
              onChange={(e) =>
                updateConfig('resourceLimits', { ...(config.resourceLimits ?? {}), cpu: e.target.value })
              }
            />
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors flex-1"
              placeholder="Memory"
              value={config.resourceLimits?.memory ?? ''}
              onChange={(e) =>
                updateConfig('resourceLimits', { ...(config.resourceLimits ?? {}), memory: e.target.value })
              }
            />
            <input
              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors flex-1"
              placeholder="Storage"
              value={config.resourceLimits?.storage ?? ''}
              onChange={(e) =>
                updateConfig('resourceLimits', { ...(config.resourceLimits ?? {}), storage: e.target.value })
              }
            />
          </div>
        </Field>
      </>
    );
  }

  if (nodeType.startsWith('container.')) {
    const config = (nodeConfig ?? {}) as ContainerConfig;
    return (
      <>
        <Field label="Image">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.image ?? ''}
            onChange={(e) => updateConfig('image', e.target.value)}
            placeholder="e.g. nginx:latest"
          />
        </Field>
        <Field label="CPU Limit">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.cpuLimit ?? ''}
            onChange={(e) => updateConfig('cpuLimit', e.target.value)}
            placeholder="e.g. 1.0"
          />
        </Field>
        <Field label="Memory Limit">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.memoryLimit ?? ''}
            onChange={(e) => updateConfig('memoryLimit', e.target.value)}
            placeholder="e.g. 512Mi"
          />
        </Field>
        <Field label="Volume Mount">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.volumeMount ?? ''}
            onChange={(e) => updateConfig('volumeMount', e.target.value)}
            placeholder="e.g. /data"
          />
        </Field>
        <Field label="Environment Variables (JSON)">
          <textarea
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
            rows={4}
            value={JSON.stringify(config.environmentVariables ?? {}, null, 2)}
            onChange={(e) => {
              try {
                updateConfig('environmentVariables', JSON.parse(e.target.value || '{}'));
              } catch {
                /* ignore */
              }
            }}
          />
        </Field>
        {nodeType === 'container.compute' && (
          <Field label="Scaling">
            <div className="flex gap-1">
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors flex-1"
                type="number"
                min={1}
                placeholder="Min"
                value={config.scaling?.min ?? 1}
                onChange={(e) =>
                  updateConfig('scaling', { ...(config.scaling ?? {}), min: parseInt(e.target.value) || 1 })
                }
              />
              <input
                className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors flex-1"
                type="number"
                min={1}
                placeholder="Max"
                value={config.scaling?.max ?? 1}
                onChange={(e) =>
                  updateConfig('scaling', { ...(config.scaling ?? {}), max: parseInt(e.target.value) || 1 })
                }
              />
            </div>
          </Field>
        )}
      </>
    );
  }

  if (nodeType === 'repo') {
    const config = (nodeConfig ?? {}) as RepoConfig;
    return (
      <>
        <Field label="Git URL">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.gitUrl ?? ''}
            onChange={(e) => updateConfig('gitUrl', e.target.value)}
            placeholder="e.g. https://github.com/user/repo.git"
          />
        </Field>
        <Field label="Branch">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.branch ?? ''}
            onChange={(e) => updateConfig('branch', e.target.value)}
            placeholder="e.g. main"
          />
        </Field>
        <Field label="Auth Token">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            type="password"
            value={config.authToken ?? ''}
            onChange={(e) => updateConfig('authToken', e.target.value)}
            placeholder="GitHub token"
          />
        </Field>
        <Field label="Auto Sync">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={String(config.autoSync ?? false)}
            onChange={(e) => updateConfig('autoSync', e.target.value === 'true')}
          >
            <option value="false">Disabled</option>
            <option value="true">Enabled</option>
          </select>
        </Field>
      </>
    );
  }

  if (nodeType === 'database') {
    const config = (nodeConfig ?? {}) as DatabaseConfig;
    return (
      <>
        <Field label="Database Type">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.dbType ?? 'postgres'}
            onChange={(e) => updateConfig('dbType', e.target.value)}
          >
            <option value="postgres">PostgreSQL</option>
            <option value="mysql">MySQL</option>
            <option value="sqlite">SQLite</option>
            <option value="mongodb">MongoDB</option>
            <option value="redis">Redis</option>
          </select>
        </Field>
        <Field label="Connection String">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.connectionString ?? ''}
            onChange={(e) => updateConfig('connectionString', e.target.value)}
            placeholder="postgresql://..."
          />
        </Field>
        <Field label="Backup Schedule (cron)">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.backupSchedule ?? ''}
            onChange={(e) => updateConfig('backupSchedule', e.target.value)}
            placeholder="e.g. 0 2 * * *"
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'vector.store') {
    const config = (nodeConfig ?? {}) as VectorStoreConfig;
    return (
      <>
        <Field label="Store Type">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.storeType ?? 'chroma'}
            onChange={(e) => updateConfig('storeType', e.target.value)}
          >
            <option value="chroma">Chroma</option>
            <option value="pinecone">Pinecone</option>
            <option value="weaviate">Weaviate</option>
            <option value="qdrant">Qdrant</option>
            <option value="milvus">Milvus</option>
          </select>
        </Field>
        <Field label="Dimensions">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            type="number"
            min={1}
            max={8192}
            value={config.dimension ?? 768}
            onChange={(e) => updateConfig('dimension', parseInt(e.target.value) || 768)}
          />
        </Field>
        <Field label="Connection String">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.connectionString ?? ''}
            onChange={(e) => updateConfig('connectionString', e.target.value)}
            placeholder="e.g. http://localhost:8000"
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'service') {
    const config = (nodeConfig ?? {}) as ServiceConfig;
    return (
      <>
        <Field label="Port">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            type="number"
            min={1}
            max={65535}
            value={config.port ?? 80}
            onChange={(e) => updateConfig('port', parseInt(e.target.value) || 80)}
          />
        </Field>
        <Field label="Protocol">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.protocol ?? 'http'}
            onChange={(e) => updateConfig('protocol', e.target.value)}
          >
            <option value="http">HTTP</option>
            <option value="https">HTTPS</option>
            <option value="grpc">gRPC</option>
            <option value="tcp">TCP</option>
          </select>
        </Field>
        <Field label="Health Check URL">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.healthCheckUrl ?? ''}
            onChange={(e) => updateConfig('healthCheckUrl', e.target.value)}
            placeholder="e.g. /health"
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'workflow.ref') {
    const config = (nodeConfig ?? {}) as WorkflowRefConfig;
    return (
      <>
        <Field label="Workflow">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.workflowId ?? ''}
            onChange={(e) => updateConfig('workflowId', e.target.value)}
          >
            <option value="">Select workflow…</option>
            {workflows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Input Mapping (JSON)">
          <textarea
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
            rows={3}
            value={JSON.stringify(config.inputMapping ?? {}, null, 2)}
            onChange={(e) => {
              try {
                updateConfig('inputMapping', JSON.parse(e.target.value || '{}'));
              } catch {
                /* ignore */
              }
            }}
          />
        </Field>
        <Field label="Output Mapping (JSON)">
          <textarea
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
            rows={3}
            value={JSON.stringify(config.outputMapping ?? {}, null, 2)}
            onChange={(e) => {
              try {
                updateConfig('outputMapping', JSON.parse(e.target.value || '{}'));
              } catch {
                /* ignore */
              }
            }}
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'agent.ref') {
    const config = (nodeConfig ?? {}) as AgentRefConfig;
    return (
      <>
        <Field label="Agent">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.agentId ?? ''}
            onChange={(e) => updateConfig('agentId', e.target.value)}
          >
            <option value="">Select agent…</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Role">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.role ?? ''}
            onChange={(e) => updateConfig('role', e.target.value)}
            placeholder="e.g. QA Engineer"
          />
        </Field>
      </>
    );
  }

  if (nodeType === 'deployment') {
    const config = (nodeConfig ?? {}) as DeploymentConfig;
    return (
      <>
        <Field label="Target Environment">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.targetEnvironment ?? ''}
            onChange={(e) => updateConfig('targetEnvironment', e.target.value)}
          >
            <option value="">Select environment…</option>
            <option value="environment.dev">Dev</option>
            <option value="environment.staging">Staging</option>
            <option value="environment.prod">Production</option>
          </select>
        </Field>
        <Field label="Strategy">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.strategy ?? 'rolling'}
            onChange={(e) => updateConfig('strategy', e.target.value)}
          >
            <option value="rolling">Rolling</option>
            <option value="blue-green">Blue/Green</option>
            <option value="canary">Canary</option>
          </select>
        </Field>
        <Field label="Auto Deploy">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={String(config.autoDeploy ?? false)}
            onChange={(e) => updateConfig('autoDeploy', e.target.value === 'true')}
          >
            <option value="false">Disabled</option>
            <option value="true">Enabled</option>
          </select>
        </Field>
      </>
    );
  }

  if (nodeType === 'endpoint') {
    const config = (nodeConfig ?? {}) as EndpointConfig;
    return (
      <>
        <Field label="Path">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.path ?? ''}
            onChange={(e) => updateConfig('path', e.target.value)}
            placeholder="e.g. /api/v1/users"
          />
        </Field>
        <Field label="Method">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.method ?? 'GET'}
            onChange={(e) => updateConfig('method', e.target.value)}
          >
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="DELETE">DELETE</option>
          </select>
        </Field>
        <Field label="Rate Limit (req/min)">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            type="number"
            min={0}
            value={config.rateLimit ?? 0}
            onChange={(e) => updateConfig('rateLimit', parseInt(e.target.value) || 0)}
          />
        </Field>
        <Field label="Auth">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.auth ?? 'none'}
            onChange={(e) => updateConfig('auth', e.target.value)}
          >
            <option value="none">None</option>
            <option value="api-key">API Key</option>
            <option value="jwt">JWT</option>
          </select>
        </Field>
      </>
    );
  }

  if (nodeType === 'secrets') {
    const config = (nodeConfig ?? {}) as SecretsConfig;
    return (
      <>
        <Field label="Provider">
          <select
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={config.provider ?? 'env'}
            onChange={(e) => updateConfig('provider', e.target.value)}
          >
            <option value="env">Environment Variables</option>
            <option value="vault">HashiCorp Vault</option>
            <option value="aws-secrets">AWS Secrets Manager</option>
            <option value="gcp-secret-manager">GCP Secret Manager</option>
          </select>
        </Field>
        <Field label="Secret Keys (comma-separated)">
          <input
            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
            value={(config.keys ?? []).join(', ')}
            onChange={(e) =>
              updateConfig(
                'keys',
                e.target.value
                  .split(',')
                  .map((k) => k.trim())
                  .filter(Boolean),
              )
            }
            placeholder="DATABASE_URL, API_KEY"
          />
        </Field>
      </>
    );
  }

  // Generic fallback
  if (nodeConfig && Object.keys(nodeConfig).length > 0) {
    const keys = Object.keys(nodeConfig);
    return (
      <>
        {keys.map((key) => {
          const val = nodeConfig[key];
          return (
            <Field key={key} label={key}>
              <div className="flex gap-1">
                <input
                  className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors"
                  value={String(val ?? '')}
                  onChange={(e) => updateConfig(key, e.target.value)}
                />
                <button
                  className="relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-md bg-transparent text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)] shrink-0 text-sm text-[var(--text-3)]"
                  title={`Remove ${key}`}
                  onClick={() => removeConfigKey(key)}
                >
                  ✕
                </button>
              </div>
            </Field>
          );
        })}
      </>
    );
  }

  return (
    <Field label="Config (JSON)">
      <textarea
        className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors font-mono text-[11px]"
        rows={4}
        value={JSON.stringify(nodeConfig ?? {}, null, 2)}
        onChange={(e) => {
          try {
            const parsed = JSON.parse(e.target.value);
            if (selectedNode) {
              onNodesChange((nds) =>
                nds.map((n) => (n.id === selectedNode.id ? { ...n, data: { ...n.data, config: parsed } } : n)),
              );
            }
          } catch {
            /* ignore */
          }
        }}
      />
    </Field>
  );
}

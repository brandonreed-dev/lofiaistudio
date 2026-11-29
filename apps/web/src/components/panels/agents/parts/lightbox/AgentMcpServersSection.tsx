import { useEffect, useRef, useState } from 'react';
import type { McpServerConfig, McpServerInfo } from '@lofiaistudio/shared';
import { Server } from 'lucide-react';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useStoragePaths } from '@/lib/queries/settings';
import { useOrchestrationStore } from '@/stores/orchestrationStore';
import {
  useConnectMcpServer,
  useCreateMcpServer,
  useDisconnectMcpServer,
  useMcpServers,
  useMcpStatuses,
} from '@/lib/queries/mcp';
import { toggleId, type AgentDraft } from '../../agentEditorHelpers';

type Patch = (partial: Partial<AgentDraft>) => void;

/**
 * The MCP half of the agent's Integrations section.
 *
 * The old section was a read-only list: there was no way to grant a server, see whether it was up, or
 * add one, and the store had no per-agent MCP allow-list at all. This is the smallest surface that
 * makes those three facts actionable:
 *
 * - a checkbox is the agent's grant (`mcpServerIds`),
 * - a status line is the host's answer (`ready · N tools`, `not connected`, `disabled`, the error),
 * - Connect/Disconnect and Add make the list runnable without curl.
 *
 * A legacy agent has no `mcpServerIds` at all. Its checkboxes start from "every enabled server", and
 * the first tick writes an explicit list — so narrowing a legacy grant does not silently revoke the
 * servers the user did not click.
 */
export function McpServersSection({ draft, patch }: { draft: AgentDraft; patch: Patch }) {
  const pushToast = useOrchestrationStore((state) => state.pushToast);
  const { data: servers = [], isLoading } = useMcpServers();
  const { data: statuses = [] } = useMcpStatuses({ enabled: servers.length > 0 });
  const { data: storagePaths } = useStoragePaths();
  const connect = useConnectMcpServer();
  const disconnect = useDisconnectMcpServer();
  const create = useCreateMcpServer();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', command: '', args: '', cwd: '', enabled: true });

  /** The Studio's configured outputs folder is the default working directory for a new server. */
  const outputsDir = storagePaths?.outputsDir ?? '';
  const cwdDefaulted = useRef(false);
  useEffect(() => {
    if (!adding) {
      cwdDefaulted.current = false;
      return;
    }
    if (!cwdDefaulted.current && outputsDir) {
      cwdDefaulted.current = true;
      // Fill only an empty field, and only once per opening, so clearing it is a real choice.
      setForm((current) => (current.cwd ? current : { ...current, cwd: outputsDir }));
    }
  }, [adding, outputsDir]);

  const statusById = new Map(statuses.map((status) => [status.id, status]));
  const busy = connect.isPending || disconnect.isPending || create.isPending;

  /** The set a first tick starts from: every enabled server for a legacy row, the stored list otherwise. */
  const selectedBase = () =>
    draft.mcpServerIdsUnset
      ? servers.filter((server) => server.enabled).map((server) => server.id)
      : draft.mcpServerIds;

  const toggle = (id: string) => {
    patch({ mcpServerIds: toggleId(selectedBase(), id), mcpServerIdsUnset: false });
  };

  const add = async () => {
    const name = form.name.trim();
    const command = form.command.trim();
    if (!name || !command) {
      pushToast('An MCP server needs a name and a command.');
      return;
    }
    try {
      const created = await create.mutateAsync({
        name,
        command,
        args: form.args.trim() ? form.args.trim().split(/\s+/) : [],
        ...(form.cwd.trim() ? { cwd: form.cwd.trim() } : {}),
        enabled: form.enabled,
      });
      // Adding a server from *this* section means "use it here": grant it immediately, preserving a
      // legacy row's other enabled servers. The user can still untick it.
      if (created?.id && form.enabled) {
        patch({ mcpServerIds: [...new Set([...selectedBase(), created.id])], mcpServerIdsUnset: false });
      }
      pushToast(`${name} added`);
      setForm({ name: '', command: '', args: '', cwd: '', enabled: true });
      setAdding(false);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : 'Could not add the MCP server');
    }
  };

  const connectOne = async (server: McpServerConfig) => {
    try {
      const info = await connect.mutateAsync(server.id);
      pushToast(`${server.name}: ${info.status === 'ready' ? `connected — ${info.toolCount} tools` : info.status}`);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : `Could not connect ${server.name}`);
    }
  };

  const disconnectOne = async (server: McpServerConfig) => {
    try {
      await disconnect.mutateAsync(server.id);
      pushToast(`${server.name} disconnected`);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : `Could not disconnect ${server.name}`);
    }
  };

  return (
    <div className="mt-2 flex flex-col gap-1.5">
      <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-3)]">MCP servers</span>
      <p className="text-xs text-[var(--text-3)]">
        Enabled stdio MCP servers expose their tools to this agent. A server must be enabled and connected before a run
        can use it; unannotated tools are treated as writes and ask for approval.
      </p>

      {isLoading ? (
        <p className="text-xs text-[var(--text-3)]">Reading MCP servers…</p>
      ) : servers.length === 0 ? (
        <p className="text-xs text-[var(--text-3)]">No MCP servers configured.</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {servers.map((server) => {
            const status = statusById.get(server.id);
            const selected = draft.mcpServerIdsUnset ? server.enabled : draft.mcpServerIds.includes(server.id);
            const ready = status?.status === 'ready';
            return (
              <div
                key={server.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--border-c)] bg-[var(--bg-1)] px-2.5 py-2 text-[13px]"
              >
                <input
                  type="checkbox"
                  checked={selected}
                  // A selected grant must remain removable even if the server was disabled later.
                  disabled={!server.enabled && !selected}
                  onChange={() => toggle(server.id)}
                  aria-label={`Allow ${server.name}`}
                />
                <Server size={13} className="shrink-0 text-[var(--text-3)]" />
                <span className="min-w-0 flex-1 truncate font-semibold text-[var(--text-1)]">{server.name}</span>
                <span
                  className="max-w-[260px] shrink-0 truncate text-[11px] text-[var(--text-3)]"
                  title={statusLabel(server, status)}
                >
                  {statusLabel(server, status)}
                </span>
                {server.enabled ? (
                  <button
                    type="button"
                    onClick={() => void (ready ? disconnectOne(server) : connectOne(server))}
                    disabled={busy}
                    aria-label={`${ready ? 'Disconnect' : 'Connect'} ${server.name}`}
                    className="shrink-0 cursor-pointer rounded-md border border-[var(--border-c)] px-2 py-0.5 text-[11px] text-[var(--text-2)] hover:bg-[var(--bg-3)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {ready ? 'Disconnect' : 'Connect'}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setAdding((value) => !value)}
          className="cursor-pointer rounded-md border border-[var(--border-c)] px-2.5 py-1 text-[11.5px] text-[var(--text-2)] hover:bg-[var(--bg-3)]"
        >
          {adding ? 'Cancel' : 'Add MCP server'}
        </button>
        <button
          type="button"
          onClick={() =>
            setForm({
              name: 'Unity MCP',
              command: 'uvx.exe',
              args: '--from mcpforunityserver==9.4.6 mcp-for-unity',
              cwd: outputsDir,
              enabled: true,
            })
          }
          className="cursor-pointer rounded-md border border-[var(--border-c)] px-2.5 py-1 text-[11.5px] text-[var(--text-2)] hover:bg-[var(--bg-3)]"
        >
          Unity preset
        </button>
      </div>

      {adding ? (
        <div className="flex flex-col gap-2 rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] p-2.5">
          <Field label="Name">
            <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </Field>
          <Field
            label="Command"
            hint="An executable, spawned without a shell. Use the full path when it is not on PATH."
          >
            <Input
              className="font-mono"
              placeholder="C:\\Users\\you\\.local\\bin\\uvx.exe"
              value={form.command}
              onChange={(event) => setForm({ ...form, command: event.target.value })}
            />
          </Field>
          <Field label="Arguments" hint="Space-separated; passed as separate argv entries.">
            <Input
              className="font-mono"
              placeholder="--from mcpforunityserver==9.4.6 mcp-for-unity"
              value={form.args}
              onChange={(event) => setForm({ ...form, args: event.target.value })}
            />
          </Field>
          <Field
            label="Working folder"
            hint={
              outputsDir
                ? `Optional. Defaults to the Studio outputs folder: ${outputsDir}.`
                : "Optional. Empty means the server's own working directory."
            }
          >
            <Input
              className="font-mono"
              value={form.cwd}
              onChange={(event) => setForm({ ...form, cwd: event.target.value })}
            />
          </Field>
          <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-1)]">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(event) => setForm({ ...form, enabled: event.target.checked })}
            />
            Enabled
          </label>
          <button
            type="button"
            onClick={() => void add()}
            disabled={busy}
            className="inline-flex h-8 w-fit cursor-pointer items-center rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white transition-colors hover:bg-[#8c6cff] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Add server
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The host's answer in the row, never an inference from the config alone. */
function statusLabel(server: McpServerConfig, status: McpServerInfo | undefined): string {
  if (!server.enabled) return 'disabled';
  if (status?.status === 'ready') return `ready · ${status.toolCount} tools`;
  if (status?.status === 'connecting') return 'starting…';
  if (status?.status === 'error') return status.lastError ?? 'error';
  return 'not connected';
}

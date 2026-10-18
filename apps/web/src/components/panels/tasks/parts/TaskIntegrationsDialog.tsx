import * as Dialog from '@radix-ui/react-dialog';
import type { Integration } from '@lofiaistudio/shared';
import { TASK_INTEGRATIONS } from '../taskCatalog';

/**
 * Where a card's `source` comes from.
 *
 * The mock's dialog is fiction: *Connect & import* invents three issues and reports
 * them as imported. There is no importer, so this lists the **real** `integrations`
 * collection — the same rows the Integrations panel edits — and the two honest actions:
 * a connected tracker can be disconnected (a real write), and an unconnected one sends
 * you to the panel that holds its token form. Nothing here claims to have synced.
 */
export function TaskIntegrationsDialog({
  open,
  integrations,
  onClose,
  onOpenIntegrations,
  onDisconnect,
}: {
  open: boolean;
  integrations: Integration[];
  onClose: () => void;
  onOpenIntegrations: () => void;
  onDisconnect: (integrationId: string) => void;
}) {
  if (!open) return null;

  /** The real row for a platform, if the Studio knows it at all. */
  const rowFor = (name: string) =>
    integrations.find((integration) => integration.name.toLowerCase() === name.toLowerCase());

  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[80vh] w-[min(560px,96vw)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-[14px] border border-[var(--border-c)] bg-[var(--bg-1)] p-5">
          <div className="flex items-center gap-2">
            <Dialog.Title className="flex-1 text-sm font-semibold">Integrations</Dialog.Title>
            <Dialog.Description className="sr-only">
              The issue trackers the Studio knows about, and whether each is connected.
            </Dialog.Description>
            <Dialog.Close asChild>
              <button
                type="button"
                className="cursor-pointer rounded-md px-2 py-1 text-[var(--text-2)] hover:bg-[var(--bg-3)]"
                aria-label="Close"
              >
                ✕
              </button>
            </Dialog.Close>
          </div>

          <p className="mt-1 mb-3.5 text-xs text-[var(--text-2)]">
            A tracker is connected when it has a row in Integrations — this list reads that collection, it does not keep
            its own copy. Importing issues from a tracker is not implemented yet.
          </p>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {TASK_INTEGRATIONS.map((platform) => {
              const row = rowFor(platform.name);
              const connected = row?.status === 'connected';
              return (
                <div
                  key={platform.name}
                  className="flex items-center gap-2.5 rounded-[12px] border border-[var(--border-c)] px-3 py-2.5"
                >
                  <span
                    className="grid h-9 w-9 flex-none place-items-center rounded-[10px] font-extrabold text-white"
                    style={{ background: platform.color }}
                    aria-hidden="true"
                  >
                    {platform.glyph}
                  </span>
                  <div className="min-w-0 flex-1">
                    <b className="block text-[13px]">{platform.name}</b>
                    <span className="text-xs text-[var(--text-2)]">
                      {connected
                        ? `Connected${row?.environment ? ` · ${row.environment}` : ''}`
                        : row
                          ? `Not connected · ${row.status.replace('_', ' ')}`
                          : 'Not set up in Integrations'}
                    </span>
                  </div>
                  {connected && row ? (
                    <button
                      type="button"
                      className="shrink-0 cursor-pointer rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-1 text-[12.5px] font-semibold"
                      onClick={() => onDisconnect(row.id)}
                    >
                      Disconnect
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="shrink-0 cursor-pointer rounded-md border border-[var(--accent)] bg-[var(--accent)] px-2.5 py-1 text-[12.5px] font-semibold text-white"
                      onClick={onOpenIntegrations}
                    >
                      Connect
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <p className="mt-3.5 text-xs text-[var(--text-2)]">
            Missing a tool? Anything with a REST API can be added as a workflow trigger.
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

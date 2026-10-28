import { CLOUD_PROVIDERS } from '@lofiaistudio/shared';
import { useNavigate } from 'react-router-dom';
import { pathForView } from '@/routes/routePaths';
import { CLOUD_PROVIDER_COLOURS } from '../../integrationCatalog';
import { IntegrationIconTile } from '../shared/IntegrationBadges';
import type { IntegrationRow, IntegrationSourceRecord } from '../../types';

/**
 * What "Connect integration" opens.
 *
 * Two of the six kinds can be created from here — a cloud provider (pick one of the
 * twelve in the catalogue, then paste a key) and a third-party integration — and the
 * other four route to the surface that owns their sign-in, because duplicating an
 * OAuth device-code flow or a Telegram token dialog would be a second implementation
 * of each. The picker says so instead of offering a form that would not work.
 *
 * A catalogue provider with `implemented: false` is named here rather than offered: a key
 * field for a provider that has no adapter can only produce a 404 at generation time.
 */
export function IntegrationSourcePicker({
  rows,
  onPick,
}: {
  rows: IntegrationRow[];
  onPick: (record: IntegrationSourceRecord) => void;
}) {
  const navigate = useNavigate();
  const configured = new Set(rows.filter((row) => row.kind === 'cloud').map((row) => row.sourceId));
  const cloudProviders = Object.values(CLOUD_PROVIDERS);
  const connectable = cloudProviders.filter((provider) => provider.implemented);
  const unavailable = cloudProviders.filter((provider) => !provider.implemented);

  return (
    <div className="min-h-0 flex-1 overflow-auto px-6 py-5">
      <h3 className="text-[15px] font-semibold">What do you want to connect?</h3>
      <p className="mt-0.5 mb-4 text-xs text-[var(--text-2)]">
        Cloud providers and third-party integrations are configured here. Mailboxes, calendars and chat relays are set
        up where their sign-in lives, so there is one place to fix them.
      </p>

      <div className="mb-5">
        <h4 className="mb-2 text-[11px] font-bold tracking-[0.06em] text-[var(--text-2)] uppercase">
          Cloud AI providers
        </h4>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2">
          {connectable.map((provider) => (
            <button
              key={provider.id}
              type="button"
              onClick={() =>
                onPick({
                  kind: 'cloud',
                  provider: {
                    id: provider.id,
                    name: provider.name,
                    supportedModalities: [...provider.supportedModalities],
                  },
                })
              }
              className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2.5 text-left transition-colors hover:border-[var(--accent)]"
            >
              <IntegrationIconTile icon="cloud" colour={CLOUD_PROVIDER_COLOURS[provider.id]} size={30} />
              <span className="min-w-0">
                <b className="block truncate text-[13px]">{provider.name}</b>
                <span className="block truncate text-[11.5px] text-[var(--text-2)]">
                  {configured.has(provider.id) ? 'Key stored · update it' : 'Add an API key'}
                </span>
              </span>
            </button>
          ))}
        </div>
        {unavailable.length > 0 && (
          <p className="mt-2 text-[11.5px] text-[var(--text-2)]">
            No adapter yet: {unavailable.map((provider) => provider.name).join(', ')}. A key for{' '}
            {unavailable.length === 1 ? 'this provider' : 'these providers'} would have nothing to run.
          </p>
        )}
      </div>

      <div className="mb-5">
        <h4 className="mb-2 text-[11px] font-bold tracking-[0.06em] text-[var(--text-2)] uppercase">
          Third-party integrations
        </h4>
        <button
          type="button"
          onClick={() =>
            onPick({
              kind: 'third-party',
              integration: {
                id: '',
                name: '',
                category: 'Custom',
                status: 'needs_config',
                createdAt: '',
                updatedAt: '',
              },
            })
          }
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-dashed border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-3 text-left transition-colors hover:border-[var(--accent)]"
        >
          <IntegrationIconTile icon="plug" colour="#5e6ad2" size={30} />
          <span>
            <b className="block text-[13px]">New integration</b>
            <span className="block text-[11.5px] text-[var(--text-2)]">
              Anything the Studio should track: a category, an environment and its config.
            </span>
          </span>
        </button>
      </div>

      <div>
        <h4 className="mb-2 text-[11px] font-bold tracking-[0.06em] text-[var(--text-2)] uppercase">
          Set up elsewhere
        </h4>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-2">
          <RouteCard
            icon="mail"
            colour="#ea4335"
            title="Mailbox"
            hint="Inbox → Add account (the OAuth sign-in lives there)"
            onClick={() => navigate(pathForView('inbox'))}
          />
          <RouteCard
            icon="calendar"
            colour="#4285f4"
            title="Calendar"
            hint="Inbox → edit the account → Calendar"
            onClick={() => navigate(pathForView('inbox'))}
          />
          <RouteCard
            icon="send"
            colour="#229ed9"
            title="Chat relay"
            hint="Chat → Channels (Telegram is the only implemented relay)"
            onClick={() => navigate(pathForView('text'))}
          />
          <RouteCard
            icon="cpu"
            colour="#6d4aff"
            title="Local runtime"
            hint="Servers — runtimes are registered there, not added here"
            onClick={() => navigate(pathForView('servers'))}
          />
        </div>
      </div>
    </div>
  );
}

function RouteCard({
  icon,
  colour,
  title,
  hint,
  onClick,
}: {
  icon: 'mail' | 'calendar' | 'send' | 'cpu';
  colour: string;
  title: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--border-c)] bg-[var(--bg-2)] px-3 py-2.5 text-left transition-colors hover:border-[var(--accent)]"
    >
      <IntegrationIconTile icon={icon} colour={colour} size={30} />
      <span className="min-w-0">
        <b className="block truncate text-[13px]">{title}</b>
        <span className="block truncate text-[11.5px] text-[var(--text-2)]">{hint}</span>
      </span>
    </button>
  );
}

import { ErrorState, LoadingState, PageHeader } from '@/components/ui/feedback';
import { useEffect, useState, useCallback } from 'react';
import { CLOUD_PROVIDERS } from '@lofiaistudio/shared';
import type { CloudProviderConfig } from '@lofiaistudio/shared';
import { KeyRound, CheckCircle, XCircle, RefreshCw, Plus, Trash2, Eye, EyeOff } from 'lucide-react';
import { useOrchestrationStore } from '@/stores/orchestrationStore';

export function CloudProvidersPanel() {
  const { openDrawer, pushToast } = useOrchestrationStore();
  const [providers, setProviders] = useState<CloudProviderConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingProvider, setEditingProvider] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [validating, setValidating] = useState<string | null>(null);
  const [validationResults, setValidationResults] = useState<Record<string, boolean>>({});

  const loadProviders = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/cloud-providers');
      const json = await res.json();
      if (json.success) {
        setProviders(json.data);
      } else {
        setLoadError('The server reported an error while loading providers.');
      }
    } catch (err) {
      console.error('Failed to load cloud providers:', err);
      setLoadError(err instanceof Error ? err.message : 'Failed to load cloud providers');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  const handleSave = async (providerId: string) => {
    try {
      const providerInfo = CLOUD_PROVIDERS[providerId as keyof typeof CLOUD_PROVIDERS];
      const res = await fetch(`/api/cloud-providers/${providerId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: apiKeyInput || undefined,
          baseUrl: baseUrlInput || undefined,
          name: providerInfo?.name || providerId,
          supportedModalities: providerInfo?.supportedModalities || [],
        }),
      });
      const json = await res.json();
      if (json.success) {
        setEditingProvider(null);
        setApiKeyInput('');
        setBaseUrlInput('');
        await loadProviders();
      }
    } catch (err) {
      console.error('Failed to save provider:', err);
      pushToast('Failed to save provider');
    }
  };

  const handleDelete = async (providerId: string) => {
    try {
      const res = await fetch(`/api/cloud-providers/${providerId}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (json.success) {
        await loadProviders();
      } else {
        pushToast('Failed to delete provider');
      }
    } catch (err) {
      console.error('Failed to delete provider:', err);
      pushToast('Failed to delete provider');
    }
  };

  const handleValidate = async (providerId: string) => {
    setValidating(providerId);
    try {
      const res = await fetch(`/api/cloud-providers/${providerId}/validate`, {
        method: 'POST',
      });
      const json = await res.json();
      if (json.success) {
        setValidationResults((prev) => ({ ...prev, [providerId]: json.data.valid }));
      } else {
        pushToast('Validation failed');
      }
    } catch (err) {
      console.error('Failed to validate provider:', err);
      pushToast('Failed to validate provider');
      setValidationResults((prev) => ({ ...prev, [providerId]: false }));
    } finally {
      setValidating(null);
    }
  };

  const isConfigured = (providerId: string) => providers.some((p) => p.id === providerId);

  return (
    <div className="mx-auto max-w-[1600px] px-7 pb-12 pt-6">
      <PageHeader
        title="Integrations"
        subtitle="Third-party service connections"
        actions={
          <button
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
            onClick={() => openDrawer('integration')}
          >
            Add integration
          </button>
        }
      />
      <div className="rounded-[10px] border border-[var(--border-c)] bg-[var(--bg-1)] transition-colors">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--border-c)] px-4 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:text-[var(--text-2)]">
            <KeyRound size={16} /> Cloud Providers
          </div>
          <div className="text-xs text-[var(--text-2)]">Configure API keys for cloud-based AI model execution</div>
        </div>
        <div className="p-4">
          {loading ? (
            <LoadingState />
          ) : loadError ? (
            <ErrorState title="Failed to load providers" message={loadError} onRetry={() => void loadProviders()} />
          ) : (
            <div className="flex flex-col">
              {Object.entries(CLOUD_PROVIDERS).map(([id, info]) => {
                const configured = isConfigured(id);
                const isEditing = editingProvider === id;
                const validationResult = validationResults[id];

                return (
                  <div
                    key={id}
                    className="flex flex-col items-stretch gap-2 border-b border-[var(--border-c)] px-4 py-3 transition-colors last:border-b-0 hover:bg-[var(--bg-2)]"
                  >
                    <div className="flex w-full items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-3)] text-[var(--text-1)] [&>svg]:h-4 [&>svg]:w-4">
                        <div
                          className="flex h-8 w-8 items-center justify-center rounded-md text-[11px] font-bold"
                          style={{
                            background: configured ? 'linear-gradient(135deg, #6366f1, #8b5cf6)' : 'var(--bg-3)',
                            color: configured ? '#fff' : 'var(--text-3)',
                          }}
                        >
                          {info.name.slice(0, 2).toUpperCase()}
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                          {info.name}
                          {configured && (
                            <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)] ml-2 text-[10px]">
                              <CheckCircle size={10} /> Configured
                            </span>
                          )}
                          {validationResult === true && (
                            <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold border-[rgba(16,185,129,0.2)] bg-[rgba(16,185,129,0.12)] text-[var(--green)] ml-1 text-[10px]">
                              Valid
                            </span>
                          )}
                          {validationResult === false && (
                            <span className="inline-flex items-center gap-[5px] rounded-xl border px-2 py-0.5 text-[11px] font-semibold ml-1 border-[var(--red)] text-[10px] text-[var(--red)]">
                              <XCircle size={10} /> Invalid
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
                          {info.supportedModalities.join(', ')}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {configured && (
                          <button
                            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                            onClick={() => handleValidate(id)}
                            disabled={validating === id}
                          >
                            <RefreshCw size={12} className={validating === id ? 'spin' : ''} /> Validate
                          </button>
                        )}
                        <button
                          className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors"
                          onClick={() => {
                            setEditingProvider(isEditing ? null : id);
                            setApiKeyInput('');
                            setBaseUrlInput('');
                            setShowKey(false);
                          }}
                        >
                          {isEditing ? (
                            'Cancel'
                          ) : configured ? (
                            'Update Key'
                          ) : (
                            <>
                              <Plus size={12} /> Add Key
                            </>
                          )}
                        </button>
                        {configured && (
                          <button
                            className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--border-c)] bg-[var(--bg-3)] px-2 text-xs font-semibold text-[var(--text-0)] transition-colors text-[var(--red)]"
                            onClick={() => handleDelete(id)}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditing && (
                      <div className="flex flex-col gap-2 rounded-lg bg-[var(--bg-2)] p-3">
                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-2)]">API Key</label>
                          <div className="flex gap-1">
                            <input
                              className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors flex-1 font-mono"
                              type={showKey ? 'text' : 'password'}
                              placeholder="sk-..."
                              value={apiKeyInput}
                              onChange={(e) => setApiKeyInput(e.target.value)}
                            />
                            <button
                              className="inline-flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-transparent px-2 text-xs font-semibold text-[var(--text-0)] transition-colors hover:bg-[var(--bg-3)]"
                              onClick={() => setShowKey(!showKey)}
                              title={showKey ? 'Hide key' : 'Show key'}
                            >
                              {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                            </button>
                          </div>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-[var(--text-2)]">Base URL (optional)</label>
                          <input
                            className="w-full rounded-md border border-[var(--border-c)] bg-[var(--bg-2)] px-2.5 py-2 text-[13px] text-[var(--text-0)] outline-none transition-colors flex-1 font-mono"
                            type="text"
                            placeholder={`https://api.${id}.com/v1`}
                            value={baseUrlInput}
                            onChange={(e) => setBaseUrlInput(e.target.value)}
                          />
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--accent)] bg-[var(--accent)] px-3 text-[13px] font-semibold text-white shadow-[0_0_14px_-4px_var(--accent-glow)] transition-colors hover:bg-[#8c6cff]"
                            onClick={() => handleSave(id)}
                            disabled={!apiKeyInput.trim()}
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

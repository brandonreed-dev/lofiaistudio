import { useState } from 'react';
import { X, Mail, RefreshCw, CheckCircle, AlertCircle, Eye, EyeOff } from 'lucide-react';
import type { EmailAccountConfig } from '@lofiaistudio/shared';

interface EmailAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (config: EmailAccountConfig) => void;
  initialConfig?: Partial<EmailAccountConfig>;
}

const DEFAULT_CONFIG: EmailAccountConfig = {
  id: '',
  provider: 'email',
  label: '',
  email: '',
  imapHost: '',
  imapPort: 993,
  imapSecurity: 'ssl',
  imapUsername: '',
  imapPassword: '',
  smtpHost: '',
  smtpPort: 587,
  smtpSecurity: 'starttls',
  smtpUsername: '',
  smtpPassword: '',
  syncEnabled: true,
  syncIntervalMinutes: 5,
  status: 'disconnected',
  createdAt: '',
  updatedAt: '',
};

const PRESETS: Record<string, Partial<EmailAccountConfig>> = {
  gmail: {
    imapHost: 'imap.gmail.com', imapPort: 993, imapSecurity: 'ssl',
    smtpHost: 'smtp.gmail.com', smtpPort: 587, smtpSecurity: 'starttls',
  },
  outlook: {
    imapHost: 'outlook.office365.com', imapPort: 993, imapSecurity: 'ssl',
    smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecurity: 'starttls',
  },
  yahoo: {
    imapHost: 'imap.mail.yahoo.com', imapPort: 993, imapSecurity: 'ssl',
    smtpHost: 'smtp.mail.yahoo.com', smtpPort: 587, smtpSecurity: 'starttls',
  },
};

export function EmailAccountModal({ isOpen, onClose, onSave, initialConfig }: EmailAccountModalProps) {
  const [config, setConfig] = useState<EmailAccountConfig>({ ...DEFAULT_CONFIG, ...initialConfig, provider: (initialConfig?.provider as EmailAccountConfig['provider']) || 'email' });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; error?: string } | null>(null);
  const [showImapPassword, setShowImapPassword] = useState(false);
  const [showSmtpPassword, setShowSmtpPassword] = useState(false);
  const [activeTab, setActiveTab] = useState<'imap' | 'smtp' | 'settings'>('imap');

  if (!isOpen) return null;

  const updateConfig = (updates: Partial<EmailAccountConfig>) => {
    setConfig((prev) => ({ ...prev, ...updates }));
    setTestResult(null);
  };

  const applyPreset = (preset: string) => {
    const presetConfig = PRESETS[preset];
    if (presetConfig) updateConfig({ ...presetConfig, provider: preset as EmailAccountConfig['provider'] });
  };

  const testConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/inbox/accounts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      const json = await res.json();
      setTestResult(json.data || { success: false, error: 'Unknown error' });
    } catch (err) {
      setTestResult({ success: false, error: (err as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = () => { onSave(config); onClose(); };
  const ic = 'orch-input';
  const lb = 'block text-xs font-medium mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div className="bg-[var(--bg-2)] border border-[var(--border-c)] rounded-lg w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-[var(--border-c)]">
          <div className="flex items-center gap-2"><Mail size={18} /><h2 className="text-base font-semibold">Connect Email Account</h2></div>
          <button onClick={onClose} className="p-1 hover:bg-[var(--bg-3)] rounded"><X size={18} /></button>
        </div>
        <div className="p-4 border-b border-[var(--border-c)]">
          <label className={lb}>Quick Setup</label>
          <div className="flex gap-2">
            {Object.keys(PRESETS).map((p) => <button key={p} onClick={() => applyPreset(p)} className="px-3 py-1.5 text-xs rounded border border-[var(--border-c)] hover:bg-[var(--bg-3)] capitalize">{p}</button>)}
          </div>
        </div>
        <div className="flex border-b border-[var(--border-c)]">
          {(['imap', 'smtp', 'settings'] as const).map((tab) => (
            <button key={tab} onClick={() => setActiveTab(tab)} className={`flex-1 px-4 py-2 text-xs font-medium uppercase ${activeTab === tab ? 'border-b-2 border-[var(--accent)] text-[var(--accent)]' : 'text-[var(--text-3)]'}`}>
              {tab === 'imap' ? 'IMAP (Receive)' : tab === 'smtp' ? 'SMTP (Send)' : 'Settings'}
            </button>
          ))}
        </div>
        <div className="p-4">
          {activeTab === 'imap' && (
            <div className="space-y-3">
              <div><label className={lb}>Email Address</label><input className={ic} type="email" placeholder="you@example.com" value={config.email} onChange={(e) => updateConfig({ email: e.target.value, imapUsername: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lb}>IMAP Server</label><input className={ic} placeholder="imap.example.com" value={config.imapHost} onChange={(e) => updateConfig({ imapHost: e.target.value })} /></div>
                <div><label className={lb}>Port</label><input className={ic} type="number" value={config.imapPort} onChange={(e) => updateConfig({ imapPort: parseInt(e.target.value) || 993 })} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lb}>Security</label><select className={ic} value={config.imapSecurity} onChange={(e) => updateConfig({ imapSecurity: e.target.value as 'ssl' | 'starttls' | 'none' })}><option value="ssl">SSL/TLS</option><option value="starttls">STARTTLS</option><option value="none">None</option></select></div>
                <div><label className={lb}>Username</label><input className={ic} placeholder={config.email || 'username'} value={config.imapUsername} onChange={(e) => updateConfig({ imapUsername: e.target.value })} /></div>
              </div>
              <div>
                <label className={lb}>Password</label>
                <div className="relative">
                  <input className={ic} type={showImapPassword ? 'text' : 'password'} placeholder="App password" value={config.imapPassword} onChange={(e) => updateConfig({ imapPassword: e.target.value })} />
                  <button onClick={() => setShowImapPassword(!showImapPassword)} className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-3)]">{showImapPassword ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                </div>
                <p className="text-[10px] text-[var(--text-3)] mt-1">For Gmail, use an App Password</p>
              </div>
            </div>
          )}
          {activeTab === 'smtp' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lb}>SMTP Server</label><input className={ic} placeholder="smtp.example.com" value={config.smtpHost} onChange={(e) => updateConfig({ smtpHost: e.target.value })} /></div>
                <div><label className={lb}>Port</label><input className={ic} type="number" value={config.smtpPort} onChange={(e) => updateConfig({ smtpPort: parseInt(e.target.value) || 587 })} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lb}>Security</label><select className={ic} value={config.smtpSecurity} onChange={(e) => updateConfig({ smtpSecurity: e.target.value as 'ssl' | 'starttls' | 'none' })}><option value="starttls">STARTTLS</option><option value="ssl">SSL/TLS</option><option value="none">None</option></select></div>
                <div><label className={lb}>Username</label><input className={ic} placeholder={config.email || 'username'} value={config.smtpUsername} onChange={(e) => updateConfig({ smtpUsername: e.target.value })} /></div>
              </div>
              <div>
                <label className={lb}>Password</label>
                <div className="relative">
                  <input className={ic} type={showSmtpPassword ? 'text' : 'password'} placeholder="App password" value={config.smtpPassword} onChange={(e) => updateConfig({ smtpPassword: e.target.value })} />
                  <button onClick={() => setShowSmtpPassword(!showSmtpPassword)} className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-3)]">{showSmtpPassword ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                </div>
              </div>
            </div>
          )}
          {activeTab === 'settings' && (
            <div className="space-y-3">
              <div><label className={lb}>Account Label</label><input className={ic} placeholder="My Email" value={config.label} onChange={(e) => updateConfig({ label: e.target.value })} /></div>
              <div className="flex items-center gap-3">
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" checked={config.syncEnabled} onChange={(e) => updateConfig({ syncEnabled: e.target.checked })} className="sr-only peer" />
                  <div className="w-9 h-5 bg-[var(--bg-3)] rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[var(--accent)]"></div>
                </label>
                <span className="text-xs">Enable automatic sync</span>
              </div>
              {config.syncEnabled && (
                <div><label className={lb}>Sync Interval</label><select className={ic} value={config.syncIntervalMinutes} onChange={(e) => updateConfig({ syncIntervalMinutes: parseInt(e.target.value) })}><option value={1}>Every minute</option><option value={5}>Every 5 min</option><option value={15}>Every 15 min</option><option value={30}>Every 30 min</option><option value={60}>Every hour</option></select></div>
              )}
            </div>
          )}
        </div>
        {testResult && (
          <div className={`mx-4 mb-3 p-3 rounded text-xs flex items-center gap-2 ${testResult.success ? 'bg-green-900/20 text-green-400' : 'bg-red-900/20 text-red-400'}`}>
            {testResult.success ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
            {testResult.success ? 'Connection successful!' : testResult.error}
          </div>
        )}
        <div className="flex items-center justify-between p-4 border-t border-[var(--border-c)]">
          <button onClick={testConnection} disabled={testing || !config.imapHost || !config.email} className="orch-btn ghost text-xs flex items-center gap-1">
            <RefreshCw size={12} className={testing ? 'spin' : ''} />
            {testing ? 'Testing...' : 'Test Connection'}
          </button>
          <div className="flex gap-2">
            <button onClick={onClose} className="orch-btn ghost text-xs">Cancel</button>
            <button onClick={handleSave} disabled={!config.imapHost || !config.email || !config.smtpHost} className="orch-btn primary text-xs">Save Account</button>
          </div>
        </div>
      </div>
    </div>
  );
}

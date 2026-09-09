import { Trash2 } from 'lucide-react';
import { useAudioStore } from '@/stores/audioStore';

/** Saved generator configs: click to load, trash to delete. */
export function SavedConfigsCard() {
  const savedConfigs = useAudioStore((s) => s.savedConfigs);
  const loadConfigIntoGenerator = useAudioStore((s) => s.loadConfigIntoGenerator);
  const deleteConfig = useAudioStore((s) => s.deleteConfig);

  if (savedConfigs.length === 0) return null;

  return (
    <div className="orch-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600 }}>Saved Configs</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {savedConfigs.map((c) => (
            <div key={c.name} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <button className="orch-btn xs" onClick={() => loadConfigIntoGenerator(c)}>{c.name}</button>
              <button className="orch-icon-btn" onClick={() => deleteConfig(c.name)}><Trash2 size={12} /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

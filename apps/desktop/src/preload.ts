import { contextBridge, ipcRenderer } from 'electron';

/**
 * The single bridge between the main process and the page: the per-launch
 * transport token, exposed as `window.__LOFI_TRANSPORT_TOKEN__` — exactly the
 * name `apps/web/src/lib/transportToken.ts` reads at runtime.
 *
 * Obtained synchronously over IPC before the page's first request, so the
 * renderer never needs Node access (`sandbox: true` stays intact) and the token
 * never needs to be baked into the bundle or placed in a URL.
 */
const transportToken: unknown = ipcRenderer.sendSync('lofi:transport-token');

contextBridge.exposeInMainWorld('__LOFI_TRANSPORT_TOKEN__', transportToken);

# Duplication Clusters — v0.2.0

The 17 clusters recorded in `docs/refactor_old/05-duplication.md` are closed. This file lists
what is still duplicated, with the canonical home each one should have. A cluster is fixed
only when its tests move with it.

## 1. Byte formatters (3 copies, different answers)

| Copy | Behaviour |
| --- | --- |
| `components/ui/feedback.tsx` `formatBytes` | `0 B`, units `KB` |
| `components/panels/models/modelPanelHelpers.ts` | `—` for 0/undefined, units `kB` |
| `components/panels/storage/storageHelpers.ts` | third variant |

**Why it has not been merged:** the three disagree about what zero means, and each answer is
pinned by a test. Merging is a product decision (does an empty file read `0 B` or `—`?), not a
refactor. Decide once, then move to `lib/format.ts` with the chosen display.

## 2. Blob downloads (5 copies)

`ui/dialog.triggerDownload`, `lib/emailAttachments.saveBlob`,
`lib/services/activityExport.downloadBlob`, `ChatMessage.downloadAsFile`,
`image/hooks/useImageDownloads.downloadImage`.

Three of the five also duplicate `URL.createObjectURL` + revoke. Canonical: `lib/download.ts`
(`downloadBlob(name, blob)` + `downloadText(name, text, mime)`), which would also give
`activityExport` and `dashboardExport` one place to declare their mime type.

## 3. Relative-time formatters (2 copies, genuinely different)

`ui/feedback.relativeTime` is relative ("3 min ago"); `lib/format.formatTime` is absolute.
**Not duplication** — do not merge. Rename the second to `formatAbsoluteTime` if a reader
keeps confusing them.

## 4. UUID generation

`crypto.randomUUID()` in most stores, `uuidv4()` from the `uuid` package in ten server
modules, and hand-rolled generators in `projects/projectGraphHelpers.ts` and
`workflows/workflowHelpers.ts` (both tested).

Canonical: one `newId()` in `packages/shared` that wraps `crypto.randomUUID`, then delete the
hand-rolled pair and the `uuid` dependency (Node 22 ships `crypto.randomUUID`).

## 5. ComfyUI workflow client surface (3 copies)

`lib/services/{image,video,model3d}Service.ts` each define `ComfyWorkflowInfo` and
`fetchComfyWorkflows` / `importComfyWorkflow` / `deleteComfyWorkflow`, differing only in
`/api/<modality>`.

Canonical: `lib/services/comfyWorkflowService.ts` parameterised by modality. The server side
was already unified into `routes/api/comfyWorkflowRoutes.ts`; this is the client half.

## 6. Modality store slices (3 copies)

`imageStore`, `videoStore`, `model3dStore` repeat the ComfyUI workflow-library slice
(`workflows`, `workflowsLoading`, `workflowsError`, `selectedWorkflowId`, `fetchWorkflows`,
`setSelectedWorkflowId`) and the `readWorkflowIdStorage` / `writeWorkflowIdStorage` pair.

Canonical: `stores/shared/comfyWorkflowSlice.ts`, created with the slice factory the other
slices already use.

## 7. Relay boilerplate (about to become 4 copies)

`telegramRelay` owns the poll loop *and* Telegram's wire protocol. F2 adds three platforms;
copying the loop three times would be the cluster this pass creates. Canonical: a
`ChannelRelay` interface (`start`/`stop`/`status`/`send`/`discover`) with one shared
backoff/watermark loop and a per-platform transport.

## 8. Idle-timer + teardown pattern (5 copies) — **closed**

`imapWatcher`, `processSupervisor`, `scheduler`, `agentRunRetention`, `usageRetention` each
hand-rolled "interval, `unref()`, clear on shutdown". They were similar enough to be worth a
helper (`startInterval(ms, fn)` returning a disposer registered for shutdown), and this file said
to do it "only if F2 adds a sixth".

**F9 added the sixth** (the Socials queue tick would have been another copy), so
`apps/server/src/services/backgroundTask.ts` now owns the pattern: `startBackgroundTask({ label,
intervalMs, run, runImmediately })` returns an idempotent disposer, `unref()`s the timer, runs once
immediately, and logs a failed tick instead of letting the rejection kill the interval.
`emailScheduler` is its first consumer, with its six tests unchanged — which is what made it a
refactor rather than a rewrite. The other four still hand-roll it; each is a one-line change when
it next needs touching, and the helper is the answer from now on.

## 9. Test harness duplication

- `MockWebSocket` is copy-pasted between `chatService.test.ts` and `groupChatService.test.ts`.
- `serversHelpers.test.ts` and `settingsHelpers.test.ts` each build their own `SystemResources`
  fixture.

Canonical: `apps/web/src/test/` factories, next to `msw.ts` and `axe.ts`.

## 10. Panel KPI shape

Every panel's helpers module defines its own `{ id, label, value, caption, tone }` KPI type and
its own tone→class mapping (`activity`, `agents`, `jobs`, `skills`, `servers`, `storage`,
`integrations`, `dashboard`, `license`).

This is acceptable duplication — the caption rules differ per domain, which is the point — but
the *type* and the tone union should be one shared shape in `panels/shared/`. The earlier
`metrics.tsx` move (Sparkline/DeltaBadge) started this; finish it when a panel next changes.

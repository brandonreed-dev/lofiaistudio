# 13 — The in-process engine, one architecture behind

**Status:** open. The *workaround* shipped (`docs/context/servers.md`), which is why this is a sprint entry
rather than a bug.

## What happened

Two GGUFs (`LiquidAI/LFM3-1.7B-GGUF`, `LiquidAI/LFM3-Omni-2B-GGUF`) declare
`general.architecture = "lfm3"`. `LLM_ARCH_LFM3` landed in llama.cpp on **2026-10-27** (commit `19ff817fb`,
*"model : add LiquidAI/LFM3-Audio-2B and LiquidAI/LFM3-Omni-2B"*). The bundled engine — node-llama-cpp
3.22.1 — was built before that, and its native library knows only `lfm2` / `lfm2moe`.

The same gap catches `gemma-embedding2` (`embeddinggemma-2-Q8_0.gguf`): the engine knows
`gemma-embedding`, not the `…2`.

A second, deeper gap: node-llama-cpp 3.22 has **no projector support at all** — no `mmproj`/`clipModelPath`
anywhere in the package. So even with a newer llama.cpp, an Omni model's vision/audio encoder could not be
loaded in-process, and its `<|audio_out|>` generation has no consumer.

## What exists instead

`llama-server` from a current llama.cpp build, reached through the `openai-compatible` runtime (tool-capable
since the assistant sprint's Phase 4). Server commands and the verification steps are in
`docs/context/servers.md`.

## What this sprint would remove

1. **Build the engine against a llama.cpp that has `LLM_ARCH_LFM3`.** node-llama-cpp's `getLlama({ build })`
   supports source builds; this means pinning the vendored `llama/llama.cpp` past `19ff817fb` and rebuilding
   the native addon on Windows (MSVC — the CUDA/Vulkan toolchains are already present under
   `@node-llama-cpp/*`). Exit: `asToolCapable`-style, a load of `LFM3-1.7B-Q8_0.gguf` succeeds in-process.
2. **Verify the chat template renders before trusting a token.** LFM3's Jinja uses macros, `tojson`,
   `raise_exception` and namespaces; a template the engine cannot render falls back to a generic wrapper
   *silently*, which would break `<think>` and `<tool_call>` handling while still producing plausible text.
   Compare the rendered prompt against the model card's own template output.
3. **Give `llamaCpp` a tool round** (`ToolCapableAdapter.chatCompleteRound`) — assistant sprint Phase 4
   step 5, deliberately deferred. The externally-served model is the reference: its structured
   `tool_calls` are the shape the in-process parser must reproduce. Everything else (gate, frames, trace,
   approval card) already exists.
4. **Projectors and draft heads.** `mmproj` needs nlc support that does not exist; MTP draft heads need a
   main-model context (`ctx_other`) which nlc does not expose. Both stay reported-not-loaded, and the server
   route is the only way to use them. Revisit when nlc gains either.
5. **Omni modalities in the app** (separate, larger): content-part messages end to end, an attach affordance
   with chips, and a `/tts` client for audio out. Until then the Omni model is a text model here.

## What would make this urgent

A daemon or packaged build where the user cannot run a second binary — there the server workaround is not
available, and step 1 becomes the only route.

## Tests today

| What | Where |
| --- | --- |
| The role table, against the real folder's architectures | `apps/server/src/adapters/ggufRoles.test.ts` |
| Listing, attachments, `excluded`, and the learned architecture rejection | `apps/server/src/adapters/llamaCpp.test.ts`, `llamaCpp.load.test.ts` |
| Encoders kept out of the chat pickers and in the vector picker | `apps/web/src/lib/queries/models.ts`, `apps/server/src/services/vectors/vectorIndexer.test.ts` |

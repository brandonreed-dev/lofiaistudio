# LoFi AI Studio: Default Skills & Workflows

*Prepared by Claude · October 28, 2026*

A proposed set of default skills and workflows for LoFi AI Studio, grouped into packs, with the design principles behind them and a short list to ship first.

## How to structure the defaults

1. **Make the first run work with zero setup.** With only the built-in runtimes (llama.cpp for text, transformers.js for Whisper, TTS and embeddings) you can already do summarizing, transcription, speech, semantic search, and everything touching Inbox, Calendar, Board and Channels. The Skills page showed 17 skills unavailable because ComfyUI was offline. A new user should never see that wall on day one, so mark every default as **Zero-setup**, **Needs a runtime**, or **Needs an account**.
2. **Ship packs, not a pile.** Skills and workflows come in themed packs (Starter, Operator, Creator, Developer, Researcher, Home & Voice). Onboarding asks “what do you want to do?” and installs one pack.
3. **Hide the plumbing.** The imported ComfyUI node skills (`CLIPTextEncode`, `KSampler`, and so on) are implementation details. Put them under an “Advanced” category. Ship high-level skills like `image.generate` that pick whichever runtime is online and fail with a “Start ComfyUI” button, not a stack trace.
4. **Bundle ffmpeg.** It quietly powers most of the “wow” workflows: cut, join, burn captions, extract audio, crop to vertical, add a voice track.
5. **Gate anything that writes, sends or deletes.** Mark those 🔒 and keep the confirmation gates. Let approvals happen from a phone through Channels, which is a wow in itself.

**Legend for “Needs”:** — = built-in · ComfyUI/Unsloth = image, video or 3D runtime · Vision = a multimodal model · ffmpeg = bundled · Account = outside service. 🔒 = writes, sends or deletes, so it needs confirmation.

## Default skills

### Text & language

| Skill | Does | Needs |
| --- | --- | --- |
| `text.summarize` | Summarize text, a URL, file or transcript to a chosen length | — |
| `text.rewrite` | Change tone, length or reading level | — |
| `text.translate` | Translate between 50+ languages | — |
| `text.extract` | Pull structured fields from text using a JSON schema (dates, amounts, names) | — |
| `text.classify` | Label text into categories you define (powers smart views) | — |
| `text.redact_pii` | Find and mask emails, phone numbers, addresses, names | — |
| `text.proofread` | Fix grammar and show the changes | — |
| `text.diff_explain` | Explain in plain English what changed between two versions | — |

### Files & data

| Skill | Does | Needs |
| --- | --- | --- |
| `fs.read_file`, `fs.list_dir`, `fs.search` | Read, list and grep the workspace | — |
| `fs.write_file` 🔒, `fs.move` 🔒 | Write, append, rename, move | — |
| `pdf.extract_text` | Text and tables from PDFs | — |
| `doc.convert` | Markdown ↔ PDF / DOCX / HTML | — |
| `data.ask_csv` | Ask a spreadsheet a question in plain English and get a table or chart | — |
| `data.chart` | Turn data into a chart image | — |

### Web

| Skill | Does | Needs |
| --- | --- | --- |
| `web.search` | Search through a local SearXNG instance | — |
| `web.fetch_page` | Clean, readable text from a URL | — |
| `web.screenshot` | Screenshot a page | — |
| `rss.fetch_feed` | Read RSS and Atom feeds | — |
| `http.request` | Generic API call with templates | — |
| `youtube.get_transcript` | Pull captions from a video | — |
| `reddit.*`, `domain.check_availability`, `youtube.upload_short` 🔒 | Already in the product | Account |

### Image

| Skill | Does | Needs |
| --- | --- | --- |
| `image.generate` | Text or reference image → image, routed to the best runtime | ComfyUI/Unsloth |
| `image.edit` | Image-to-image, inpaint | ComfyUI |
| `image.upscale` | 2–4× upscale | ComfyUI |
| `image.remove_background` | Cut out the subject | ComfyUI |
| `image.describe` | Caption and alt text | Vision |
| `image.ocr` | Read text from images | Vision |
| `image.contact_sheet` | Tile many images into one grid | — |
| `image.batch_convert` | Resize and convert formats | — |

### Audio & voice

| Skill | Does | Needs |
| --- | --- | --- |
| `audio.transcribe` | Whisper with timestamps | — |
| `voice.speak` | Text to speech with a saved voice | — |
| `audio.extract_from_video` | Pull the audio track | ffmpeg |
| `audio.find_silence` | Detect and cut dead air | ffmpeg |
| `audio.trim` / `audio.concat` | Cut and join | ffmpeg |
| `speech.analyze` | Pace, filler words, clarity | — |

### Video

| Skill | Does | Needs |
| --- | --- | --- |
| `video.generate` | Text or image → video | Unsloth/ComfyUI |
| `video.extend` | Continue from the last frame | Unsloth/ComfyUI |
| `video.cut` / `video.concat` | Trim and join | ffmpeg |
| `video.burn_captions` | Burn subtitles in | ffmpeg |
| `video.add_audio` | Add or replace the audio track | ffmpeg |
| `video.vertical_crop` | Smart 9:16 reframe | ffmpeg |
| `video.best_frame` | Pick the best thumbnail frame | Vision |

### 3D

| Skill | Does | Needs |
| --- | --- | --- |
| `model3d.generate` | Text or image → mesh | ComfyUI |
| `model3d.turntable` | Render a spinning video or GIF | ffmpeg |
| `model3d.convert` | GLB / OBJ / STL / PLY | — |
| `model3d.decimate` | Reduce polygon count | — |

### Inbox, Calendar, Board, Channels

| Skill | Does | Needs |
| --- | --- | --- |
| `inbox.search`, `inbox.summarize_thread` | Find and summarize mail | Account |
| `inbox.draft_reply` | Draft only, never send | Account |
| `inbox.send` 🔒 | Send with approval | Account |
| `inbox.triage` | Label and sort into smart views | Account |
| `calendar.find_slot`, `calendar.detect_conflicts` | Scheduling checks | Account |
| `calendar.create_event` 🔒 | Add an event | Account |
| `board.create_task`, `board.update_task`, `board.comment`, `board.assign_to_agent` | Run the task board | — |
| `channel.post_message` 🔒 | Post to Slack, Discord, Telegram or Teams | Account |
| `channel.ask_approval` | Send Approve/Reject buttons and wait for the answer | Account |
| `notify.desktop` | Local notification | — |

### Code & repos

| Skill | Does | Needs |
| --- | --- | --- |
| `code.read_project` | Tree plus key files, summarized | — |
| `code.review_diff` | Review a change | — |
| `code.write_tests` | Draft tests | — |
| `code.run_js` / `code.run_py` | Sandboxed execution | — |
| `repo.diff`, `repo.changelog` | Git status, diff, release notes from commits | — |
| `repo.commit` 🔒 | Commit with approval | — |

### Memory & knowledge

| Skill | Does | Needs |
| --- | --- | --- |
| `memory.remember` / `memory.recall` | Persistent agent memory | — |
| `knowledge.index_folder` | Embed a folder or document set | — |
| `knowledge.search` | Semantic search | — |
| `knowledge.answer` | Answer with citations | — |

### Studio self-management

These are what make LoFi AI Studio feel different from other automation tools.

| Skill | Does | Needs |
| --- | --- | --- |
| `studio.runtime_status`, `studio.start_runtime` 🔒 | Let an agent check and start servers | — |
| `studio.load_model` 🔒 / `studio.unload_model` 🔒 | Manage memory | — |
| `studio.benchmark_model` | Tokens/s and latency on this machine | — |
| `studio.search_activity` | Ask your own logs: “what failed yesterday and why?” | — |
| `studio.run_workflow`, `studio.schedule_job` 🔒 | Agents orchestrate the studio | — |
| `studio.create_skill` 🔒 | Agents build skills from a description | — |
| `studio.storage_report`, `studio.cleanup_outputs` 🔒 | Disk usage and cleanup | — |

### Orchestration

| Skill | Does | Needs |
| --- | --- | --- |
| `ai.ask` | Call any installed model by name | — |
| `ai.compare_models` | Same prompt across several models | — |
| `ai.judge` | Score candidates against a rubric | — |
| `ai.second_opinion` | Judge & Jury on a question | — |
| `ai.plan` | Break a goal into steps | — |

## Default workflows

⭐ marks the “Wow, you can do that?” ones.

### Starter pack (zero-setup)

1. ⭐ **Voice memo → everything.** Record, transcribe, classify, then file it as a note, Board task, calendar event or email draft.
2. **Summarize anything.** URL, PDF, file or audio becomes a summary, key points and open questions.
3. ⭐ **Chat with a folder.** Index it once, then ask questions with citations. Fully offline.
4. ⭐ **Morning briefing, narrated.** RSS, Reddit, inbox, calendar and Board become a spoken audio briefing, scheduled via Jobs and delivered to Telegram or your desktop.
5. ⭐ **Meeting recorder → minutes & tasks.** Transcribe, summarize, extract action items, create Board tasks (some assigned to agents), draft a recap email.
6. **Translate and read aloud.** Text or audio in one language comes out spoken in another.
7. ⭐ **Second opinion.** The Judge & Jury room as a one-click workflow: several models answer, a judge synthesizes and flags disagreement.
8. **Studio health + self-heal.** Extend Runtime Health Check: if a runtime is down, restart it, retry, and if that fails post to a channel and open a Board task with the logs attached.

### Operator pack (Inbox, Calendar, Board, Channels)

9. ⭐ **Inbox autopilot with phone approval.** A new email is classified, a reply is drafted, a task or event is created if needed, and an Approve/Edit/Skip message goes to Telegram or Slack. Nothing sends until you tap.
10. **Meeting prep brief.** Ten minutes before an event, pull linked emails, Board tasks and past notes, then push a one-page brief to your phone.
11. **Calendar guardian.** Detect conflicts, propose new times, draft the emails.
12. **Weekly review.** Activity, Board and Calendar become a report and a “next week” plan.
13. **Task from anything.** React to a message, email or chat and get a Board task with full context.
14. **Agent standup.** Agents post what they did and what’s blocked, summarized into one channel message each morning.
15. **Follow-up chaser.** Sent mail with no reply after N days gets a drafted nudge.
16. **Receipt & invoice processor.** Attachments are read by a vision model, fields land in a CSV, and you get a monthly summary.
17. **Support triage.** A channel or email message is classified, answered with a draft, and ticketed.

### Creator pack (ComfyUI/Unsloth + ffmpeg)

18. ⭐ **Idea → YouTube Short.** The launch demo: script, voice, scene images or clips, captions, render, upload (with approval). Run it from a single Chat prompt.
19. ⭐ **Long video or podcast → clips.** Transcribe, find the best moments, cut, crop to 9:16, burn captions.
20. ⭐ **Dub my video.** Transcribe, translate, speak in the new language, mux the audio, add subtitles. All local.
21. **Storybook maker.** Story, illustrations, narration, then video or PDF.
22. ⭐ **Photo → 3D → turntable video.** A product photo becomes a mesh and a spinning clip.
23. **Game asset forge.** Concept art, a consistent image set, 3D models, a sprite sheet.
24. **Thumbnail lab.** A title becomes four variants, and you vote in Chat or on Telegram.
25. **Storyboard → animatic.** Script, a still per scene, image-to-video, a voiceover track.
26. **Product shots.** Remove the background, generate scenes, upscale.
27. **Auto-caption.** Transcribe and burn subtitles in one step.

### Developer pack

28. **Review on save.** Watch a project folder, review the diff, add tests, open Board tasks for issues.
29. **Repo → docs.** README, docs and changelog from the code and commit history.
30. **Bug report → issue.** A Discord or email report becomes a clean, reproducible issue in your tracker.
31. ⭐ **Model bake-off (CookBook).** Run the same task set across installed models, judge quality and speed, then recommend the best model per task and set the defaults.
32. **Log detective.** Read Activity failures, explain the cause, and propose a fix or a new skill.

### Researcher pack

33. **Deep research report.** Search, read, cross-check, then a cited document.
34. **Lecture or paper → study kit.** Study guide, quiz and flashcards.
35. **Watch a topic.** On a schedule, monitor sources and alert only on meaningful changes.
36. **Name my project.** Brainstorm names, check domains (the skill already exists), generate a logo and tagline.

### Home & voice pack

37. ⭐ **Push-to-talk assistant.** Hold a hotkey, speak, and an agent answers aloud.
38. ⭐ **Privacy scrub.** Redact personal data from documents and images locally before sharing. A strong local-first demo.
39. **Speech coach.** Record, analyze pace and filler words, and get feedback.
40. **Journal / dream log.** Voice becomes a transcript, an illustration and an archived entry.
41. **File butler.** Watch a folder, name files by content, sort them, remove duplicates.
42. **Webhook → anything.** An outside event triggers an agent and posts to a channel.

## What would make people say “wow”

- **“Make this a workflow.”** After a chat that worked, one click turns the conversation into a saved workflow. The skill-creation permission already points at this.
- **Run on example.** Bundle a sample audio file, PDF and photo so every default has a working demo in five seconds, offline.
- **Approvals on your phone.** Workflows 9 and 18 pause and ask in Telegram or Slack.
- **Explain this run.** On any run in Activity, a button that explains in plain English what happened and why it failed.
- **Slash commands.** `/short “idea”`, `/brief`, `/dub video.mp4 es` straight from Chat.

## If you only ship ten for the launch

**Voice memo → everything, Chat with a folder, Meeting recorder, Narrated briefing, Second opinion, Inbox autopilot, Idea → YouTube Short, Dub my video, Model bake-off, Privacy scrub.**

The first six work with nothing installed beyond the built-ins. The last four are the cross-modal and local-only differentiators, which is what cold audiences on r/LocalLLaMA and Hacker News respond to.

## Next step

Turn any of these into importable JSON skill and workflow definitions, or seed the Marketplace pages with them.

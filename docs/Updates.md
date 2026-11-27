# Things that need updating

## General
- Parameters panels and model/provider pills need better styling and more consistency across panels.
- **Bug** Theme selection doesn't persist after refresh or server restart. Also set dark to default.
- **Feature** Allow user to set custom "System Theme"
- Change "Activity log" to a "Notification" button that shows recent toast notifications (with a red dot indicating unseen notifications).
- Change lazy load of all pages (which slows down the initial user loading of the page), to lazy load only the page the user is viewing.
- **Bug** The searchbar at the top has a gray overlay that is over the search popup instead of under it when the user clicks into it.

## Sign up / On boarding flow
- **Feature** First user sign-in should have a quick walkthrough/tutorial.
- **Feature** Force users to use an account. When the user starts LoFi AI Studio for the first time, they should have to set up an admin account.

## Dashboard
- Test Activity showing in stats after running tests (when the projects tests are run, the records show those non existent models being called and failing/succeeding).
- Top selection needs better responsive styling.
- Model leaderboard needs pagination (show 10 at a time).
- VRAM needs to be fixed (use system instead of runtime).
- Change Top Border of `Requests`, `Tokens generated`, `Throughput`, `Generation time`, `Workflow runs`, `Assets generated`, `Active agents`, and `Agent tasks` to match other panels styling.

## Activity
- **Bug** In mobile view, the `Date selection`, `refresh button`, and `export csv button` don't wrap below the Activity title and description, causing the description to be scrunched.
- Test Activity showing in stats after running tests.
- Event log needs pagination (show 10 at a time).

## Inbox
- Compose needs AI Assistant w/ options.
- **Bug** Inbox summary runs repeatedly even when no new emails haven't been synced.

## Socials
- Needs testing with accounts.
- Write a post needs AI Assistant w/ options.

## Calendar
- **Bug** Needs better mobile layout (The right side of the calendar that shows day/week/month/agenda view is scrunched to the point of being illegible).
- New event needs AI Assistant w/ options.
- Needs Model & Parameters selection like the other panels.

## Tasks 
- **Bug** In mobile view, the `Date selection`, `refresh button`, and `export csv button` don't wrap below the Activity title and description, causing the description to be scrunched.
- Tasks editing needs AI Assistant w/ options.
- Needs Model & Parameters selection like the other panels.
- Add Top border to Boards that match their circle color that is next to their title (Backlog, Todo, In progress, etc).
- **Bug** The `+ New task` button has a c in it.
- **Bug** The `+ Integration` button currently shows "ComfyUI + Ollama" and should be changed to a button like `+ New task`.

## Chat
- Needs better responsive layout. The previous chat section on the left takes up too much space scrunching the chat area.
- Add pagination to Previous chats in Chat (show 15 at a time).
- **Bug** Agents can't use skills/workflows.
- Templates. 
- - Templates should be editable from the Templates tab with a popup.
- Parameters.
- - **Feature** Needs to support mmproj so chat and agents can see attached images.
- - **Feature** STT and TTS selection should support llama-cpp (GGUF) as an audio provider since llama-cpp supports it.
- - Chat Memory needs [`First Message Only`, `Last Message Only`, `First and Last Message`]
- **Feature** Change Emoji in chat to tag and a Tag tab to search and look through tagged prompts and replies.
- **Feature** Chat needs to be able to reference project files without attaching them.
- **Feature** Chat needs more formatting and display options for its replies [`3D Models`, `Images`, `etc.`].
- **Feature** Chat needs a plan mode like other AI chats (as well as the ability to ask the user a `Multiple choice` question)
- **Feature** Chat should show `Thinking...` with a dropdown to show the thinking instead of it disappearing.
- **Feature** Chat should support more harness capabilities like [`RAG`, `SubAgents`, `etc.`].
- **Bug** New assistant window is made every time the server starts.
- **Feature** Add `Prompts` tab and change "Template" button on chat to a "Prompts" button with AI Assistant w/ options.
- - **Bug** Channels that are disabled still get checked for updates (server keeps polling). 

## Image
- **Feature** Prompts Tab and a `+ Prompt` button. 
- **Feature** Tags Tab and the ability to search/sort the History tab by Tag.

## Audio
- Parameters.
- - **Feature** Add llama-cpp provider and GGUF support. (I've added `whisper-medium-Q4_K_M.gguf`, `qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf`, `Qwen3-ASR-0.6B-Q8_0.gguf` (as well as its mmproj file), `omnivoice-base-Q4_K_M.gguf` (as well as its tokenizer), `LFM3-Audio-2B-Q4_K_M.gguf` (as well as its mmproj file)).
- **Feature** Prompts Tab and a `+ Prompt` button in TTS. 
- **Feature** Tags Tab and the ability to search/sort the History tab by Tag.

## Video
- **Feature** Prompts Tab and a `+ Prompt` button. 
- **Feature** Tags Tab and the ability to search/sort the History tab by Tag.

## 3D Models
- **Feature** Prompts Tab and a `+ Prompt` button. 
- **Feature** Tags Tab and the ability to search/sort the History tab by Tag.

## Code
- **Bug** Mouse scroll wheel doesn't scroll horizontal Files selection.
- **Bug** Mouse scroll wheel doesn't scroll vertical Files content.

## Agents
- **Bug** `Sort:` text is cut off visually because of .py-2 class padding.
- **Bug** Test data shows up in data.
- **Bug** `Run` button and `Run a task` button don't really do anything and should be removed.
- Edit/Configure.
- - Status should only be a label (available if available, busy if running a workflow, idle if idle, disabled if disabled) and the user should only choose whether the Agent is disabled or available (not 'active').
- - Avatar image URL should instead be an image selector (upload or select from generated/storage)
- - **Bug** TTS and SST only show Qwen3 as options, should support onnx/gguf.
- - **Feature** Add Integrations support for Agents to use (currently Agents can't see any of the ArtCraft integrations, I also want to later add `MCP`'s to Integrations and will want the Agents that are given access to those tools the ability to see and use them as well)
- Change top border of `Agents online`, `Agent tasks`, `Success rate`, `Tokens used`, and `Scheduled runs` to match other panels styling.

## Workflows
- Make `All workflows` the first tab instead of `Editor`
- `+ New workflow` button should open up a popup instead of the side bar like the other panels.
- `All workflows` needs grid and list view.
-  Change `Runs` Tab to `History`.
- **Feature** Add analytics/charts/pills to top of workflows like Agents/skills/etc panels have.

## Skills
- **Bug** `All categories`, `All execution`, `Any status`, and `Sort:` select text's get cut off visually because of padding.
- Add a History tab like the other panels.
- Needs further testing
- Needs more/better Defaults
- Add pagination to skills.
- Change Top border of `Installed skills`, `Runs - 7 days`, `Success rate`, `Avg latency`, `Unavailable now`, and `Not run this window` to match other panels.

## Jobs

## Projects
- Add Top border to projects like the other panels have for their analytics/charts/pills. 
- `+ New project` button should a popup instead of the side bar like other panels. Should also have the ability to assign/change the color for their new Top border (as well as other relevent settings for the project).

## Servers
- `Runtime VRAM` should be changed to `System VRAM` since none of the runtimes report their VRAM usage.
- `Built=in` select drop down text cuts off vertically due to padding.

## Models
- **Bug** Catalog always has qwen pre-entered in search.
- **Bug** `Memory in use` showing "Not Reported", change to `System Memory` and also add a fifth `System VRAM` pill.
- Add Top Border for `Installed models`, `Loaded in memory`, `On disk`, `Memory in use`, and `System VRAM` like other panels.
- Add pagination (show 10 at a time).

## Storage
- **Bug** Preview should follow the users scroll position (so they don't have to scroll to the top in order to see the preview that is supposed to be next to their selection)

## Integrations
- **Bug** When runtimes are deactivated they still get polled to see if they are online.
- Remove Replicate, FaiAI.
- Add MCP support (I currently have unityMCP installed on my computer and want my agents to be able to see and use it, but plan to add more MCP's as well).

## Settings
- Mobile access `Pair a device` doesn't persist after server restart

## Users

## License


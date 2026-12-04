# FilmAgent: current end-user flow (as built)

Snapshot of the working tree on branch `prompts-one-system`. Every node is grounded in code; citations are `file:line`.
FilmJam is the light top-down layout board inside FilmAgent (users also call it "FigJam"; the code comment at `components/film/SceneBoard.js:232` says "FigJam's dotted sheet").

Legend: **user** = what the director does · **agent** = tool the session agent calls · **surface** = right-side view or session message · **jam** = FilmJam control · **warn** = pain point (⚠).

## 1. Flow diagram

```mermaid
flowchart TD
  classDef user fill:#fff4d6,stroke:#c99a00,color:#000
  classDef agent fill:#e3f0ff,stroke:#3a78c2,color:#000
  classDef surface fill:#e9f7ec,stroke:#2f8f4e,color:#000
  classDef jam fill:#f3e8ff,stroke:#7b4cc2,color:#000
  classDef warn fill:#ffe1e1,stroke:#c0392b,color:#000,stroke-width:2px

  TOP["Top tab: FilmAgent (default)"]:::user
  TOP --> LAYOUT["LEFT session 460px | RIGHT Preview / Generations / Library / FilmJam"]:::surface

  subgraph S1["Concept / Script"]
    IDEA["Type idea in composer<br/>'Say what you want, @ … / …'"]:::user
    REFS{"Add refs?"}:::user
    ATT["Attach / drag-drop / Browse / @ menu"]:::user
    WS["write_screenplay"]:::agent
    SCRIPT_HIDDEN["⚠ Script not shown in FilmAgent<br/>only in Studio tab"]:::warn
    IDEA --> REFS
    REFS -- yes --> ATT --> IDEA
    REFS -- no --> WS --> SCRIPT_HIDDEN
  end

  subgraph S2["Cast & World"]
    SL["shot_list"]:::agent
    CAST["cast → plates"]:::agent
    VAR["variations"]:::agent
    SV["scene_views"]:::agent
    PLATES["Plates land in Preview grid"]:::surface
    SL --> CAST --> PLATES
    PLATES -. "more looks?" .-> VAR --> PLATES
    CAST --> SV --> PLATES
  end

  subgraph S3["Storyboard"]
    SB["storyboard (1 sheet)"]:::agent
    SBOUT["Sheet in Preview; ⚠ panels not linked to shots"]:::warn
    SB --> SBOUT
  end

  subgraph S4["FilmJam layout & reel"]
    ENTRY{"How to start previz? ⚠ 6 ways"}:::warn
    E1["Click FilmJam tab"]:::user
    E2["Chat 'previz' → open_scene"]:::agent
    E3["/previz"]:::user
    E5["/layout N or chat → layout_scene"]:::agent
    E4["/previz @P1 → renders directly"]:::user
    JAM["FilmJam board<br/>title · 16:9/21:9 · 5–30 s · Open a saved layout · Start over"]:::jam
    BACK["Banner: Back to the board you had"]:::jam
    ADD["Add: Character / Camera / Object ▾"]:::jam
    INSP["Inspector: Name, Colour, Plate, Facing °, Position m, Moves, Lens, Cut order, Move"]:::jam
    BLK["Show blockout (grey video under board)"]:::jam
    WP["Write prompt (read-only text)"]:::jam
    SW{"Send blockout video?"}:::jam
    RP["Render previz → save_scene + previz_video"]:::jam
    SAY1["App posts a 'you' message for you<br/>agent waits + looks"]:::surface
    PVOUT["Previz take T# lands in Preview ⚠ not on board"]:::warn
    LP["Look pass on T# (needs previz + plates)"]:::jam
    LP2["/look @T4 or chat → look_pass"]:::user
    LPOUT["Look-pass take in Preview"]:::surface
    ENTRY --> E1 & E2 & E3 & E5 & E4
    E1 & E2 & E3 --> JAM
    E5 --> BACK --> JAM
    JAM --> ADD --> INSP --> BLK --> WP --> SW --> RP --> SAY1 --> PVOUT
    E4 --> SAY1
    PVOUT -- "switch back to FilmJam" --> LP --> LPOUT
    PVOUT --> LP2 --> LPOUT
  end

  subgraph S5["Shoot"]
    WPR["write_prompt"]:::agent
    GV["generate_video (draft)"]:::agent
    RUN["Running chip → Generations tab"]:::surface
    TAKE["Take T# in Preview (newest auto-shown)"]:::surface
    FIN["finish → final ⚠ chat-only, no button"]:::warn
    WPR --> GV --> RUN --> TAKE
    TAKE --> FIN
  end

  subgraph S6["Notes & Edit"]
    NOTE{"Note on a take?"}:::user
    ED1["Preview 'Edit' link → sends /edit @T#"]:::user
    ED2["/edit @T3"]:::user
    ED3["agent open_edit"]:::agent
    WB["Edit workbench takes over right side<br/>⚠ clicking any tab = Cancel"]:::warn
    USE["Paint marks + notes → 'Use this'"]:::user
    EV["write_prompt video_edit → edit_video"]:::agent
    REGEN["Perf/camera note → new generate_video"]:::agent
    NOTE -- "where-based" --> ED1 & ED2 & ED3 --> WB --> USE --> EV --> TAKE2["Edited take in Preview"]:::surface
    NOTE -- "performance / timing" --> REGEN --> TAKE2
  end

  subgraph S7["Cut"]
    ASM["Ask in chat → assemble"]:::agent
    CUT["'Cut' result in Preview grid"]:::surface
    NOCUT["⚠ No timeline / take-order surface"]:::warn
    ASM --> CUT --> NOCUT
  end

  LAYOUT --> IDEA
  SCRIPT_HIDDEN --> SL
  PLATES --> SB
  PLATES --> ENTRY
  LPOUT --> WPR
  PLATES -- "skip previz" --> WPR
  TAKE --> NOTE
  TAKE2 --> ASM
  TAKE --> ASM
```

## 2. Walkthrough (one line per step)

1. App opens on top tab **FilmAgent** by default (`activeModelId` = `'film-agent'`) — `pages/index.js:43`, button `pages/index.js:380-386`; siblings Studio / Canvas / Tools `pages/index.js:387-406`.
2. Layout: LEFT session (min 340, max 460 px), RIGHT views Preview / Generations / Library / FilmJam — `components/film/FilmAgentPlayground.js:29-30`, grid `:201`, tab strip `:207-211`.
3. Header: film title (click to rename), Open, New, ⚙ Project settings… / Skills and prompts… — `FilmAgentPlayground.js:33-68`.
4. Empty session hint: "Attach references or a clip and say what you want. Type @ …" — `components/film/Session.js:282`.
5. **Decision: add references?** Attach (paperclip) `Session.js:318`, Browse drawer "Everything in this film" `Session.js:319,325`, drag-drop onto panel `Session.js:275-277`, @ menu via `RefList` with "Browse" row `Session.js:312-315`, `components/film/RefPicker.js:75`.
6. Type the idea; placeholder "Say what you want, @ for anything, / for commands" — `Session.js:320`; Enter sends `Session.js:254-272`.
7. Agent steps appear inline as plain-English lines from the STEP map — `Session.js:13-44`; prompts expand under `<details>` `Session.js:69-78`.
8. Agent writes the script with `write_screenplay` — `skills/agent/film-agent/SKILL.md:45`, tool `utils/film/tools.js:71`; the script never shows on the right (results list = media only, `utils/film/tools.js:1089`).
9. Agent breaks down with `shot_list` — `SKILL.md:45`, `tools.js:72`; again no surface in FilmAgent.
10. Agent casts with `cast` (plates for who is waiting) — `SKILL.md:49`, `tools.js:74`; optional `variations` — `SKILL.md:50`, `tools.js:75`.
11. Agent draws `scene_views` — `SKILL.md:45`, `tools.js:73`.
12. Plates land in **Preview**: newest finished result auto-shown, grid with Sort / Kind / Tag — `components/film/Preview.js:127-131,174-185`.
13. Optional `storyboard` (one sheet, panels only if named) — `SKILL.md:57`, `tools.js:76`.
14. **Decision: how to start previz** — (a) click FilmJam tab `FilmAgentPlayground.js:208`; (b) chat "previz" → `open_scene` `SKILL.md:58`, `scripts/film-agent-extension.mjs:79-85`; (c) `/previz` `film-agent-extension.mjs:88-92`; (d) `/previz @P1` renders immediately `film-agent-extension.mjs:93-101`; (e) `/layout 2` `film-agent-extension.mjs:106-120`; (f) chat "lay out scene 2" → `layout_scene` auto-opens FilmJam `film-agent-extension.mjs:68`, `SKILL.md:59`.
15. Auto-switch to FilmJam on `open_view` event (only for events after first poll) — `FilmAgentPlayground.js:117-120`.
16. If a layout arrives over a changed board: banner "Pn is open. Back to the board you had" — `components/film/SceneBoard.js:214-225,425`.
17. FilmJam header: Scene title, frame shape 16:9/21:9, Duration 5–30 s, "from Pn", "Open a saved layout", Start over — `SceneBoard.js:359-365`.
18. Empty-state hint (no selection): "Add characters, cameras and objects… type /layout and its number" — `SceneBoard.js:426`.
19. Canvas: dotted grid, scroll zoom, pan, − / + / Fit — `SceneBoard.js:385-391`.
20. Add bar: Character / Camera / Object ▾ (wall, door, window, building, tree + props) — `SceneBoard.js:392-410`, presets `:16`.
21. Inspector: Name, Colour, **Plate** ("The picture it becomes", RefField) — `SceneBoard.js:430-445`; Facing °, Position m `:446-447`; Width/Depth/Height m `:451-453`; Moves "+ Add moves" / "During shot" `:460-471`; camera Lens mm, Height m, **Cut order**, Move (push/pan/track) `:480-489`.
22. Show blockout / Hide blockout → grey video re-drawn 0.5 s after each change — `SceneBoard.js:509,163-179,413-421`.
23. Write prompt → `previz_video` dry run; prompt shows read-only in the inspector — `SceneBoard.js:180-183,495-500,510`.
24. **Decision: Send blockout video** switch — `SceneBoard.js:508`.
25. Render previz → `save_scene` (new P#) then `previz_video`; toast; app posts a "you" message into the session for the agent to watch — `SceneBoard.js:184-193,511`.
26. Previz take T# lands in **Preview** (FilmJam does not show it); user must switch tab — `FilmAgentPlayground.js:220`, `SceneBoard.js:191`.
27. While rendering: Running chip above composer → click opens **Generations** — `Session.js:157-178,294`, `FilmAgentPlayground.js:202`; tab badge count `:209`.
28. Agent `wait` + `look`, reports in session — `SKILL.md:61`.
29. Look pass: footer button disabled until a finished previz of the last-rendered plan AND at least one Plate — `SceneBoard.js:196-204,512-514`; also `/look @T4` `film-agent-extension.mjs:123-137` or chat `SKILL.md:60`.
30. Shoot: agent `write_prompt` → `generate_video` (draft unless final asked) — `SKILL.md:11,19,62`, `tools.js:83,93`.
31. Final: only via chat → `finish` — `SKILL.md:19`, `tools.js:85`; no Final control in Preview (`Preview.js:162-168`).
32. **Decision: note on a take** — where-based → Edit; performance/timing → new take — `SKILL.md:21-23`.
33. Edit entry: Preview "Edit" link (posts `/edit @T#` as your message) `Preview.js:166`, `FilmAgentPlayground.js:219`; `/edit @T3` `Session.js:112-125`, `film-agent-extension.mjs:138-155`; agent `open_edit` `film-agent-extension.mjs:72-78`.
34. Edit workbench replaces right side ("Edit video": Play/scrub, paint marks, note, picture per mark, Cancel / Use this); any tab click cancels it — `components/film/EditVideo.js:122-183`, `FilmAgentPlayground.js:167-180,208,216-217`.
35. "Use this" → answer sent, view jumps to Preview; agent does `write_prompt` video_edit → `edit_video` — `FilmAgentPlayground.js:171-176`, `SKILL.md:33`.
36. Organise in Preview: rename, tags, Compare with parent, Back to latest, Prompt — `Preview.js:84-113,166-171`.
37. Library tab: search, kind, delete — `components/film/Library.js:48-62`.
38. Cut: chat only → `assemble` joins each shot's newest take in film order; lands as "Cut" result — `tools.js:95,537-547`, `Session.js:25`.
39. `/reset` clears the session, film stays — `film-agent-extension.mjs:9,156-165`.

## 3. Pain points

### Duplicate entry points (16)
- ⚠ **Previz: 6 ways** — FilmJam tab, chat → `open_scene`, `/previz`, `/previz @P1`, `/layout N`, chat → `layout_scene` (step 14). `/previz` and `open_scene` do the same thing; `/previz @P1` renders a plan without ever showing the board.
- ⚠ **Edit: 3 ways** — Preview "Edit", `/edit`, agent `open_edit` (step 33). The Preview link is really `/edit` typed for you.
- ⚠ **Look pass: 3 ways** — FilmJam button, `/look @T4`, chat (step 29).
- ⚠ **References in: 4 ways** — Attach, drag-drop, Browse, @ menu (step 5). (FilmJam Plate uses a fifth picker instance, `RefField`.)
- ⚠ Open a saved plan: "Open a saved layout" picker vs `/previz @P1` vs agent opening one (steps 14, 17).

### Tab switches (canonical concept → cut: 7 manual)
1. FilmAgent → **Studio** to read the script / shot list (no FilmAgent surface) and 2. back.
3. FilmJam → **Preview** to watch the previz take (step 26).
4. Preview → **FilmJam** to press Look pass (step 29).
5. FilmJam → **Preview** to watch the look pass.
6. Running chip → **Generations** to see progress (step 27, optional but the only progress view besides the chip).
7. Preview → find "Cut" in the grid (no dedicated surface).
- Automatic switches the user does not control: FilmJam on `open_view` (step 15), Preview after "Use this" (step 35), workbench takeover (step 34).

### Dead ends
- ⚠ Script, shot list, scenes/shots are invisible in FilmAgent; only session text mentions them (step 8-9).
- ⚠ Look pass greyed out with only a tooltip as explanation; needs a finished previz of the *last-rendered* plan, so opening an older plan via picker keeps it disabled until it is rendered again (`SceneBoard.js:198,512-513`).
- ⚠ Plate field is empty until plates exist ("Nothing to pick in this film yet", `RefPicker.js:134`) — FilmJam before Cast is a dead end for Look pass.
- ⚠ Write prompt output is read-only; to change it you change the board (`SceneBoard.js:189`).
- ⚠ Layout lives only in browser localStorage until Render previz (`SceneBoard.js:22,54`): there is no Save; every render makes a new P#.
- ⚠ Clicking any right tab during an Edit workbench silently cancels it (`FilmAgentPlayground.js:208`).
- ⚠ `/edit` on a plan (P#) errors "Edit its schematic, or plan again" — there is no schematic surface (`Session.js:122`).
- ⚠ Storyboard sheet does not feed FilmJam or shots; it is a picture in the grid (step 13).

### Jargon labels
- "Plate", "Look pass", "blockout", "Send blockout video", "previz", "Cut order", "plan" / P#, R#/T# names, "Write prompt" (it does not write anything you keep), "Organise", "variations", "Generations" vs "Preview" vs "Library" (three result lists).
- Session lines for tools missing from the STEP map print the raw tool name: `layout_scene`, `look_pass`, `save_scene`, `enhance_prompt`, `add_media`, `ensure_project` (`Session.js:13-45`).
- FilmJam posts long instructions to the agent as if *you* typed them ("…Wait for it, look at it, and tell me in a few lines…", `SceneBoard.js:192,203`).

### Missing surfaces
- ⚠ No cut / take-order / timeline surface; `assemble` takes "each shot's newest take, in film order" with no way to choose (`tools.js:95`).
- ⚠ No Final button on a draft (chat-only `finish`).
- ⚠ Style, look and length are never asked: the agent is told to change them "only if they ask" (`SKILL.md:70`); FilmJam duration is capped 5–30 s and ratio 16:9/21:9 only.
- ⚠ No shot list / scene navigator to pick "scene 2" for `/layout 2` — the user must know the number.
- ⚠ Previz result is not shown next to the board that made it.

## Counts
- Idea → first moving picture, **full pipeline** (script → shots → cast → layout → previz): **7 user actions** (type idea, ask shot list, ask cast, `/layout 1`, adjust board, Render previz, switch to Preview) plus ~6 agent tool calls.
- Idea → first moving picture, **shortest chat path**: 2 user actions (one message → `generate_video`, watch in Preview).
- Manual tab switches in the canonical flow: **7**.
- Duplicate entry points: **16** (previz 6, edit 3, look pass 3, refs 4).

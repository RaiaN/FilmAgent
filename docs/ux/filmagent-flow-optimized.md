# FilmAgent: optimised flow (director review, 3 iterations)

Input: `docs/ux/filmagent-flow-current.md` plus the code on branch `prompts-one-system`.
Test case: a 2-scene stylized 3D animated short, about 40 s a scene, two characters, a kite, a tractor cab and a cottonwood.

Rules applied throughout: the LEFT session drives everything through film tools. The RIGHT side only views, sorts, filters, tags and labels, except the two hand workbenches (FilmJam, Edit). Agents do single jobs. Each action has one way in: chat plus at most one button. Net-zero surface. Plain words. FilmJam has one Duration of 5–30 s. Every reference pick uses RefPicker. No silent fallbacks. A Seedance 2.5 take is up to 30 s, draft 480p before final 1080p. The grey blockout stays free.

## Metrics

| | Current | v1 | v2 | v3 (final) |
|---|---|---|---|---|
| User actions, idea → first moving picture (full path) | 7 | 7 | 6 | 6 |
| Manual tab switches (idea → cut) | 7 | 3 | 1 | 1 |
| Duplicate entry points (previz / edit / look / refs) | 16 (6/3/3/4) | 9 (2/2/2/3) | 8 (2/2/2/2) | 8 (2/2/2/2) |
| Visible FilmJam footer controls | 5 | 4 | 3 | 3 |
| Slash commands | 5 | 3 | 3 | 3 |
| Nouns to learn | 10 | 7 | 4 | 4 |
| Right-side tabs | 4 | 6 | 4 | 4 |

The 10 nouns today are: Plate, Look pass, blockout, previz, plan/P#, take/T#, Cut order, Generations (beside Preview and Library), Write prompt, variations.
The 4 nouns in v3 are: previz, blockout, take (T#), layout (P#). The rest become plain words.

---

## Iteration 1: walking the current flow as a director

The short: "Two kids fly a kite over a farm; the kite snags in a cottonwood; Grandpa's tractor cab gets them up there. Stylized 3D, about 40 s a scene."

Frictions, in a director's words:

1. **Nobody asked me the look or the length.** I said "stylized 3D". The writer came back with "16mm film stock", and every plate after it was wrong, so I had to redraw the lot. In a studio, look and runtime are settled on day one. Here the skill says to change a look "only if they ask" (`SKILL.md:70`), but the screenplay step invents one anyway.
2. **I can't read my own script.** The script and the shot list exist, but only in the Studio tab. Breaking down the script is the job, and it happens off-screen (steps 8–9).
3. **The breakdown ignored my runtime.** I asked for about 40 s a scene and got 12 s. The shot-list skill caps a scene at 15 s (`skills/tools/shot-list/SKILL.md:36`), but a Seedance 2.5 take runs to 30 s.
4. **The props I wrote were never built.** There was no plate for the tractor cab or the cottonwood. Vis-dev skipped story-critical props.
5. **"@The-Kite" didn't resolve.** Typing a name the way it is written should just work, and the error didn't tell me which names *do* work.
6. **There are six doors into layout.** The tab, `/previz`, `/previz @P1`, `/layout N`, "previz" and "lay out scene 2". I only need one: "lay out scene 1."
7. **The board has two buttons that aren't decisions.** "Send blockout video" is a technical switch I'd never turn off. "Write prompt" shows text I can't change. A layout artist shouldn't face those.
8. **My previz leaves the board.** I press Render, and the result turns up in another tab. Reviewing a layout means watching it *next to the layout*.
9. **The look pass button is grey with no reason on screen.** It wants a finished previz of "the last-rendered plan" plus plates.
10. **Every render is a new P#**, even when I didn't touch the board, and the layout lives only in this browser until I render.
11. **I lose my marks if I click a tab while editing.** The workbench cancels without a word (`FilmAgentPlayground.js:208`).
12. **There's no Final button.** I approve dailies by looking, not by typing.
13. **I can't say which take goes in the cut.** `assemble` takes "the newest take per shot". In editorial, the director picks the circled take.
14. **FilmJam talks for me.** It posts a paragraph as if I had typed "Wait for it, look at it, and tell me in a few lines…".
15. **The words are crew jargon:** Plate, Look pass, Cut order, Generations versus Preview versus Library.

### Flow v1

The fixes: ask look and length up front, add a Script tab, collapse previz to chat plus the tab, show the previz on the board, add a Cut tab with take order, and lock tabs while editing.

```mermaid
flowchart TD
  A[Type idea] --> Q1[Agent asks look] --> Q2[Agent asks length]
  Q2 --> WS[write_screenplay + shot_list] --> SC[Script tab: read + say OK]
  SC --> CAST[cast + scene_views → plates in Preview]
  CAST --> L["'lay out scene 1' or /layout 1 → FilmJam"]
  L --> ADJ[Adjust board · Show blockout free]
  ADJ --> RP[Render previz → plays ON the board]
  RP --> LP[Render with looks on the board]
  LP --> SHOT[write_prompt → generate_video draft]
  SHOT --> PV[Preview: Edit · Final]
  PV --> CUT[Cut tab: order takes → assemble]
```

v1 cost: 7 actions (idea, look, length, OK script, /layout 1, adjust, Render), 3 tab switches (Script, Preview, Cut), 6 right tabs.

## Iteration 2: walking v1 again (director, then first-time user)

As the **director**:
- Look and length are two questions where one would do, and I usually know both at once. Ask only for what is missing, in one line.
- The Cut tab is a third workbench in disguise, and the rules forbid that without a user decision. What I actually need is a **circle** on a take. Preview already has `★ Picked` (`Preview.js:15`). `assemble` should take the picked take per shot and tell me the order it used.
- The Script tab plus Preview plus Generations plus Library plus FilmJam plus Cut makes six tabs. That's fatter, not slimmer. Generations shows the same renders as the session's Running chip and Preview. Its one unique job is listing failures, and that becomes a Kind filter in Preview. **The Script tab takes Generations' slot**, so the tab count stays net-zero.
- On the board, Show blockout, Render previz and Render with looks are the three real decisions: free check, paid draft, paid dressed pass. Nothing else belongs in the footer.

As a **first-time user**:
- "Plate" means nothing to them. The inspector field should read **"Looks like"**, with the RefPicker unchanged.
- "Look pass" becomes **"Render with looks"**. When it is disabled, the reason sits in the footer status text instead of a tooltip.
- "Cut order" becomes **"Shot order"**.
- To find "scene 2" they need numbers. The Script tab shows `1 · EXT. FARM – DAY · 40 s · 3 shots`, so `/layout 2` is discoverable without a new button.
- Session lines print raw tool names (`layout_scene`, `look_pass`…). Give them plain lines.

### Flow v2

```mermaid
flowchart TD
  A[Type idea] --> Q["Agent asks only what's missing: look + length (one line)"]
  Q --> WS[write_screenplay look verbatim → shot_list honours length]
  WS --> SC[Script tab shows scenes + shots · director says go]
  SC --> CAST[cast incl. every named prop → plates]
  CAST --> L["'lay out scene 1' / /layout 1 → FilmJam opens"]
  L --> ADJ[Adjust · Show blockout free]
  ADJ --> RP["Render previz (480p draft) → plays beside board; unchanged board reuses P#"]
  RP --> LP[Render with looks]
  LP --> SHOT[agent shoots the scene: draft]
  SHOT --> PV["Preview: ★ Pick · Edit · Final (all post to chat)"]
  PV --> ASM["'cut it' → assemble picked takes, reply lists order"]
```

v2 cost: 6 actions (idea, look+length, go, /layout 1, adjust, Render). 1 tab switch (to Script, to read; FilmJam opens by itself and previz plays there). 4 right tabs: Script · Preview · Library · FilmJam.
v2 also proposed: FilmJam layout autosaved to the cloud as a draft plan, a scene picker in the FilmJam header, and a check in `cast` that every named prop has a plate.

## Iteration 3: pressure test against the rules and the cost

| v2 item | Rule check | Cost | Verdict |
|---|---|---|---|
| Ask look + length once | session drives; conversational concierge prefers one ask at a time. One line naming only the missing fields is still one turn | SKILL text | **Keep**. Ask only what is missing |
| Screenplay keeps the look verbatim | "LLM promises need code checks" | param + one corrective re-ask | **Keep** |
| Shot list honours length (≤30 s a scene) | 30 s take rule | skill text + sum check | **Keep** |
| Script tab replacing Generations | view-only, net-zero tabs | new read-only view, Failed filter moved to Preview | **Keep** (biggest UX win) |
| Previz plays on the board | workbench shows its own result | reuse the blockout pane | **Keep** |
| Unchanged board reuses its P# | no bloat | compare before save | **Keep** |
| Autosave layout to cloud | good, but a new persistence path | save_scene semantics change | **Later** |
| Scene picker in FilmJam header | a second way in to layout (duplicate) | — | **Cut** |
| ★ Pick drives assemble | right side may label; chat drives | `takeOf` change | **Keep**; reply must name the order (no silent choice) |
| Final link on drafts | memory: "Final = button on a draft"; posts to chat like Edit | 1 link | **Keep** |
| cast plates every named prop | a promise needs a check | needs a prop list from shot_list | **Later** (do the reporting half now: cast names script props without plates) |
| Delete Write prompt, Send blockout switch | prompt shown on the take; chat can say "without blockout" | delete | **Keep** |
| Delete /previz, /look | one way in | delete + tests | **Keep** |
| FilmJam messages as app notices, not "you" | honesty | needs a Session event type | **Later**; shorten to one line now |

### Final flow v3

```mermaid
flowchart TD
  classDef user fill:#fff4d6,stroke:#c99a00,color:#000
  classDef agent fill:#e3f0ff,stroke:#3a78c2,color:#000
  classDef view fill:#e9f7ec,stroke:#2f8f4e,color:#000
  classDef bench fill:#f3e8ff,stroke:#7b4cc2,color:#000
  A[Type idea · @ / Browse for refs]:::user --> Q{Look or length missing?}:::agent
  Q -- yes --> QA[One line: look + length]:::user --> WS
  Q -- no --> WS[write_screenplay look verbatim → shot_list ≤30 s/scene]:::agent
  WS --> SC[Script tab: scenes · seconds · shots]:::view
  SC --> GO[Director: go / notes]:::user --> CAST[cast + scene_views → plates in Preview]:::agent
  CAST --> L["'lay out scene 1' or /layout 1"]:::user --> FJ[FilmJam opens on P#]:::bench
  FJ --> ADJ[Move people · cameras · Duration 5–30 s · Show blockout free]:::bench
  ADJ --> RP[Render previz 480p · same board = same P#]:::bench
  RP --> PVB[Previz plays under the board · session reports]:::view
  PVB --> LP[Render with looks]:::bench --> SHOT[write_prompt → generate_video draft]:::agent
  SHOT --> PV["Preview: ★ Pick · Edit · Final"]:::view
  PV -- Edit --> ED[Edit workbench · tabs locked until Use this / Cancel]:::bench --> PV
  PV -- "'cut it'" --> ASM[assemble: picked else newest, order listed]:::agent --> PV
```

v3: 6 actions to the first moving picture. 1 manual tab switch (Script). 8 entry points: previz = chat (incl. `/layout`) + FilmJam tab; edit = chat (incl. `/edit`) + Preview Edit; look = chat + board button; refs = @ list + Browse drawer (paperclip and drag-drop upload into the same picker). 3 footer controls. 3 slash commands (`/layout`, `/edit`, `/reset`). 4 right tabs.

---

## IMPLEMENTATION SPEC (v3)

### Do now, ordered by value (about a day)

**1. Look kept verbatim in the screenplay** (fixes the redraw round)
- `utils/film/tools.js:71` `write_screenplay`: add param `look: str("The look the director named, their words unchanged.")`.
- `write_screenplay` at ~`tools.js:524`: pass `look` to `writeScreenplay`. After writing, if `look` is given and the script does not contain it (case-insensitive), re-ask once with the note "Keep the look exactly: <look>". If it still fails, `fail('The script changed the look to …; it must be "<look>".')`.
- `skills/tools/screenplay/SKILL.md`: one rule, "When a look is given, write it unchanged; never choose a film stock, format or style yourself."
- `skills/agent/film-agent/SKILL.md:70` ("The director's words"): add "Before `write_screenplay`, if the director has not said the look or the length, ask for what is missing in one line. Pass the look as `look`."
- Accept: brief "stylized 3D" gives a script that contains "stylized 3D" and no "16mm". A unit test with a stub model that returns "16mm" sees exactly one re-ask and then a failure.

**2. Shot list honours the asked length**
- `skills/tools/shot-list/SKILL.md:36`: "an integer 4–15" becomes "an integer 4–30 … when the director gave a length for the scene or the film, use it".
- `tools.js:72` `shot_list`: add `seconds: { type: 'number', description: 'The length the director asked for, per scene, if any.' }`. If given, a scene off by more than 20 % gets one corrective re-ask, then the reply carries `seconds_changed` (stated, not silent).
- Check the clamp in `utils/film/suiteConfig` (`clampShotSeconds`) allows 30 for Seedance 2.5.
- Accept: "about 40 s a scene" gives scenes of 30 s (the cap), and the reply says so. "20 s" gives 16–24 s.

**3. Script tab replaces Generations** (closes the biggest tab switch)
- `components/film/FilmAgentPlayground.js:30`: `VIEWS` becomes `[['script','Script'],['preview','Preview'],['library','Library'],['scene','FilmJam']]`. Delete the `generations` branch (`:223`) and the `GenerationsView` import (`:5`).
- New read-only `components/film/ScriptView.js` (~80 lines) from the `studio` state already in the playground (`:73`): `studio.script` text, then each scene as `N · slugline · seconds s · k shots`, with each shot's line. No buttons. Empty state: "Tell the session your idea; the script shows here."
- `components/film/Session.js:294`: the Running chip `onShow` switches to Preview filtered to running. Add a ✕ per row that calls the existing `cancel(name)`, since cancel used to live in Generations.
- `components/film/Preview.js:20` `arrange`: Kind gains `failed`. With `kind==='failed'`, show failed results and their `error`.
- Accept: after `shot_list`, the Script tab lists 2 scenes with numbers and seconds. Failed renders are reachable via Kind ▸ Failed. Running renders can be cancelled from the session chip. Still 4 tabs.

**4. FilmJam footer: 5 controls to 3, previz shown on the board**
- `components/film/SceneBoard.js:508`: delete the "Send blockout video" switch. Delete the `withBlockout` state; always send `blockout: true`. Chat ("without the blockout") still reaches `previz_video blockout:false`.
- `SceneBoard.js:510` and `:180-183`, `:495-500`: delete "Write prompt", `writePrompt` and the read-only prompt panel. The prompt stays visible under the take in Preview ("Prompt" details, `Preview.js:169`).
- `SceneBoard.js:509`: keep "Show blockout". When `previz` (`:197`) exists, the blockout pane shows the grey blockout and the previz take side by side, labelled "Blockout" and "<T#> previz".
- `SceneBoard.js:512-514`: rename the button to "Render with looks". Move the disabled reason into the footer status text (`:505`): "Render a previz of this layout first" / "Give a shape a look first (Looks like)".
- Accept: the footer shows exactly Show blockout · Render previz · Render with looks. After Render previz finishes, the take plays under the board without a tab switch.

**5. Unchanged board reuses its P#**
- `SceneBoard.js:184-186` `render`: if `from` is set and `JSON.stringify(normalized scene) === JSON.stringify(plan(from).scene)`, skip `save_scene` and call `previz_video {plan: from}`.
- Accept: pressing Render previz twice without edits makes 2 takes under one P#. One edit, then Render, makes a new P#.

**6. Edit workbench is not cancelled by a tab click**
- `FilmAgentPlayground.js:212`: `onClick={() => { if (workbench) cancelEdit(); setView(k); }}` becomes a no-op while `workbench` is open. Tabs render muted with `title="Finish the edit: Use this or Cancel"`.
- Accept: with Edit open, clicking FilmJam keeps the marks. Only Cancel or Use this closes it.

**7. One way in: delete `/previz` and `/look`**
- `scripts/film-agent-extension.mjs:5,7` (`FILM_COMMANDS`) and `:86-104`, `:121-137`: remove both commands. Keep `open_scene`, `look_pass`, `/layout`, `/edit`, `/reset`.
- `skills/agent/film-agent/SKILL.md:58-61`: drop the `/look @T4` mention and the "A layout the director names (P3) renders only with previz_video" line now owned by chat.
- `tests/filmExtension.test.js`: update the command list.
- Accept: `/` lists layout, edit, reset. "Render the previz of P3" in chat still renders via `previz_video plan:P3`.

**8. ★ Pick decides the cut; the reply says the order**
- `utils/film/studio/model.js:207` `takeOf`: the newest take with `status==='picked'`, else the newest take not rejected.
- `tools.js:95` (description) and `:537` `assemble`: the description becomes "Join each shot's picked take (newest where none is picked), in film order". Return `order: [{ shot, take, picked }]` so the agent states it.
- `tools.js:68` `pick`: allow takes; drop "A take needs no pick". Preview already shows ★ Picked.
- Accept: with T3 picked over a newer T5 on shot 1, the cut uses T3 and the reply lists `1A: T3 (picked)`.

**9. Final link on a draft**
- `components/film/Preview.js:166`: beside "Edit", show "Final" when `shown.type==='video' && shown.isDraft && DONE[shown.status]`. It calls `say(\`Make @${name} final\`)` (wire `onFinal` from `FilmAgentPlayground.js:219` like `onEdit`).
- Accept: clicking Final on a 480p draft posts one line, the agent calls `finish`, and a 1080p take appears with the draft as parent.

**10. Plain words and plain session lines**
- `SceneBoard.js:430-445`: inspector label "Plate" becomes "Looks like" (hint "The picture this shape becomes"). `:480-489`: "Cut order" becomes "Shot order".
- `Session.js:13-44` STEP map: add `layout_scene` "Laying the scene out on FilmJam", `look_pass` "Rendering with looks", `save_scene` "Keeping the layout", `enhance_prompt` "Rewriting the prompt", `add_media` "Adding to the film", `ensure_project` "Opening the film".
- `SceneBoard.js:192,203`: the posted text becomes one line: `@T7 is the previz of @P3. Check people and cameras against the layout.` / `@T9 renders @T7 with looks. Check each shape became its look.`
- Accept: no raw tool name appears in the session for a full run. FilmJam messages are one line each.

**11. Bugs in the same pass**
- **Dashed mentions**: `tools.js:150` `CITATION`. Before matching, normalise `[‐-―−]` to `-` in the prompt and in `resolveMention` (`utils/film/studio/assets.js:65`). `find` (`tools.js:206`) error: list the citable element mentions too: `…The film has: R1, T3; and by name: @The-Kite, @Grandpa.` (from `s.elements` with a picked plate, via `mentionSlug`).
  Accept: test `@The-Kite`, `@The–Kite` (en dash) and `@the-kite` all resolve to the kite's plate. An unknown name lists `@The-Kite`.
- **First prop grey**: `utils/film/core/layout.js` `toScene` props `color: PALETTE[(PALETTE.length - 1 - k …)]` gives `grey` for k=0 (`utils/film/scene/format.js:8`, grey is last and means set pieces). Use a prop palette without `grey`/`white`: `const PROP = PALETTE.filter((c) => c !== 'grey' && c !== 'white'); color: PROP[(PROP.length - 1 - k) % PROP.length]`.
  Accept: a layout with 1 prop colours it purple, not grey.
- **previz_video repeat-failure guard**: `tools.js:~733`. Compute `fingerprint = fingerprintOf({ previz: holder?.name || 'scene', prompt, blockout: !!withBlockout, seconds })`, call `refuseFailed(s, fingerprint, director_asked_retry)` before `start`, and store `fingerprint` in `base`. Add `director_asked_retry` to the tool params like `generate_video`.
  Accept: a second identical previz after a failure is refused with the same message `generate_video` gives.
- **.gitignore**: lines 42–43, the two `tools` entries become one `/tools/`.
  Accept: `git check-ignore skills/tools/shot-list/SKILL.md` prints nothing, and `git check-ignore tools/x` still matches.
- **Props named in the script but never plated** (reporting half only): `cast` reply adds `unplated: [...]` for props the shot list names with no plate. The agent states them.
  Accept: the farm short reports "tractor cab, cottonwood" when they were not drawn.

Verify with `npx next build` plus `tests/filmBoardTools.test.js`, `tests/filmExtension.test.js` and `tests/filmSession.test.js` (update counts and labels).

### Later, or needs a user decision
- **Cloud autosave of the FilmJam layout** (today it is localStorage until Render, `SceneBoard.js:22,54`). This changes `save_scene` semantics (one draft plan per scene, updated in place). Decide whether a P# may change after creation.
- **FilmJam messages as app notices** rather than "you". Needs a Session event type for app-originated lines.
- **cast must plate every named prop** (the generation half, with one corrective re-ask). Needs a prop list carried from `shot_list`.
- **Take order other than film order** (reordering shots in the cut). Any drag surface is a third workbench: user decision.
- **Storyboard panels feeding layout/shots** (`storyboard` is a picture today).
- **More frame shapes** than 16:9 / 21:9 in FilmJam.
- **Overlap with the Studio tab** (script/shots now visible in FilmAgent): decide whether Studio stays a top tab.

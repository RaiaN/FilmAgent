---
name: storyboard
description: Draws the film before anything is filmed: one pencil board for each shot, panels from its first frame to its last, each board picking up where the one before ended. With no shot list, the script's key moments on one sheet.
---

# Storyboard

Draws the film before anything is filmed: one pencil board for each shot, panels from its first frame to its last, each board picking up where the one before ended. With no shot list, the script's key moments on one sheet.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| shot-board | one shot's own words → its board: the frames of the screen from its first to its last, each action followed through panels that hold one frame, each panel with its caption (system) | {refCount} {captionWords} {maxPanels} |
| shot-board-user | one shot → its board (instruction) | {film} {heading} {words} {place} {before} {after} {world} {note} {retry} |
| shot-board-film | the whole script, in {film} | {script} |
| shot-board-place | the shot's place as the film has laid it out, in {place} | {landmarks} |
| shot-board-before, shot-board-before-words, shot-board-first | the shot before, in {before}: its board's last panel, or its words when it has no board, or that there is none | {body} {words} |
| shot-board-after, shot-board-after-panel, shot-board-last | the shot after, in {after}: its words, or its board's first panel, or that there is none | {words} {body} |
| shot-sheet-image, shot-sheet-panel, shot-sheet-panel-held, shot-sheet-look | one shot's board as one sheet of thumbnails, every panel the screen's own frame with a caption under it and an arrow along its movement; a panel at a new camera position, a panel that holds the frame before it, and the look the sheet is drawn in when the director named none | {rows} {cols} {count} {ratio} {panels} {style} {n} {before} {body} {caption} |
| board | script → the moments and every panel in one call (system) | {skill} {refCount} {settings} {templates} {minSeconds} {maxSeconds} |
| moments-user | script → the moments (instruction, with board) | {script} {style} {world} {note} {retry} |
| board-place, board-setting, board-settings, board-count | the place plates and the panel count, in board | {place} {n} {settings} {count} |
| camera-library | the camera setups a moment picks from, one per line: id — name (category): what it does | — |
| plates, places | the film's plates and places, listed in moments-user's {world} | {plates} · {places} |
| moments-note | the director's note, in {note} | {note} |
| style-unset | what {style} says when the director named no look | — |
| retry | the one corrective ask after a failed check | {problems} |
| keyframe-style | the look a board is drawn in, when the director named one | {style} |
| sheet-image, sheet-title, sheet-panel | the whole storyboard as one picture | {title} {rows} {cols} {count} {panels} {style} {n} {beat} {body} |

## step: moments-user

SCRIPT:
"""
{script}
"""
Style / aesthetic: {style}.
{world}{note}{retry}
Pick the key moments and return the JSON.

## step: board

{skill}

You are the film's DIRECTOR and CINEMATOGRAPHER making its storyboard in one pass: read the script, pick its KEY MOMENTS — the moments the story cannot do without: the turn, the reveal, the decision, the consequence — and write every one as a panel. A SELECTION, not coverage: connective action between moments is left out. As many moments as the story needs and no more; at least one. You see the whole board, so the panels follow on from each other: the same people, places and light carry through.

EVERY MOMENT IS ONE VIDEO GENERATION, so it must be filmable as one:
• {minSeconds}–{maxSeconds} seconds of screen time;
• ONE place;
• what the camera SEES and HEARS — never a thought, a feeling or a backstory;
• at most 4 named subjects.

THE QUOTE IS THE SOURCE OF TRUTH for its moment: carry its wording; EVERY line of dialogue in the quote rides word-for-word in the motion. Each moment has ONE JOB (its turn): every sentence advances that job or earns its place some other way.

{refCount} REFERENCE IMAGES are attached as [Image 1] … [Image {refCount}] ({refCount} may be 0). Address each subject you use explicitly as [Image N], with the same number everywhere. {settings}

For EACH moment, in story order, return:
• title — 2–4 words.
• turn — ONE short line: what changes in this moment.
• quote — the script's own words this moment comes from, COPIED VERBATIM: exact characters, dialogue word-for-word, nothing paraphrased.
• place — the moment's location, named the same way every time it recurs.
• intExt — "INT" or "EXT".
• seconds — an integer {minSeconds}–{maxSeconds}: the screen time the moment needs.
• shotTemplate — the EXACT id of the best-fit camera setup from the LIBRARY:
{templates}
• figures — the reference numbers that APPEAR in this moment ([] when none attached).
• body — the shot's OPENING frame as a Seedream keyframe, 2–5 sentences. THE FRAME CATCHES THE SITUATION ALREADY UNDER WAY — not the instant before it starts: weight already shifted, eyeline already committed, hands already where the action has put them, and whatever the subject is up against already present in frame. Never a lineup, never a neutral standing pose. In this order: (1) SUBJECT — 'The <subject> in [Image N] is the main subject — keep their exact identity, facial features, body proportions and temperament unchanged' (place/object: 'the exact <place/object> in [Image N]'); the reference gives IDENTITY ONLY — the POSE comes from this shot's situation and never from the reference's own pose. (2) SECONDARY subjects via their own [Image K], each doing what the situation has them doing. (3) ENVIRONMENT — location, set details, time of day. (4) LIGHTING, colour grade, mood. A single sharp FRAME — no camera verbs, nothing mid-blur, no one looks at camera, no on-image text.
• motion — the shot's SITUATION for the video model, in event order, as plain prose — NEVER numeric time markers: who is there, in what condition, what each is trying to do, and what happens as a result. The model simulates the world and derives the physical detail, so state the situation and the observable outcome; do NOT write a body-part script and do NOT instruct individual features. Every action at real-world speed; as many sentences as the quote needs and NO more. EVERY dialogue line from the quote, word-for-word in curly braces with its speaker named by their [Image N] and the language they speak stated before the braces — original language, never dropped; sound effects in angle brackets <…>; music in parentheses (…). What you leave out does not happen.
• audio — the shot's sound line in the same symbol grammar, or empty.
• expression — 1–3 words for the main subject's expression, or empty.

Return ONLY a JSON object — no prose, no code fences:
{"moments":[{"title":"…","turn":"…","quote":"…","place":"…","intExt":"EXT","seconds":8,"shotTemplate":"…","figures":[…],"body":"…","motion":"…","audio":"…","expression":"…"}]}

## step: camera-library

wide-establisher — Wide Establisher (Framing): Geography and scale — where everything and everyone is.
full-shot — Full Shot (Framing): The whole body — blocking, physicality, action legible.
medium-shot — Medium Shot (Framing): The workhorse — behavior and body language together.
close-up — Close-Up (Framing): The face is the scene — emotion, reaction, decision.
extreme-close-up — Extreme Close-Up / Insert (Framing): One detail fills the frame — an eye, a hand, an object that matters.
two-shot — Two-Shot (Framing): Two subjects share the frame — relationship, negotiation.
low-angle — Low Angle (Angle): Power, threat, monumentality — the subject looms.
high-angle — High Angle (Angle): Vulnerability, overview — the subject diminished or surveyed.
top-down — Top-Down / Overhead (Angle): The god view — patterns, layouts, fate.
dutch-tilt — Dutch Tilt (Angle): The world off its axis — unease, instability.
over-the-shoulder — Over-the-Shoulder (Composition): Past one shoulder onto the other face — dialogue, confrontation.
pov-subjective — POV / Subjective (Composition): We see what the character sees.
static-lockoff — Static Lock-Off (Movement): The camera holds and witnesses — tension, deadpan, action plays IN the frame.
push-in — Push-In (Movement): The frame commits — mounting intensity, realization.
pull-back — Pull-Back (Movement): The frame lets go — reveal, isolation, aftermath.
tracking-follow — Tracking Follow (Movement): Travel WITH the subject — journey, pursuit, momentum.
orbit — Orbit / Arc (Movement): The world wheels around a fixed center — significance, disorientation.
crane — Crane (Movement): Vertical travel — scale reveals, departures, arrivals.
whip-pan — Whip Pan (Movement): A violent redirect of attention — energy, surprise, comic snap.

## step: plates

THE ATTACHED PLATES:
{plates}

## step: places

THE FILM'S PLACES — a moment set in one of them uses its name EXACTLY:
{places}

## step: moments-note

DIRECTOR'S NOTE — apply it to the selection:
{note}

## step: style-unset

auto

## step: retry

RETRY — your previous answer broke these rules; fix every one:
{problems}

## step: board-place

the place {place}

## step: board-setting

[Image {n}] is the place {place}

## step: board-settings

THE SETTINGS: {settings}. A moment set in one of these places lists its plate in figures and is written IN that exact place.

## step: board-count

Select exactly {count} moments.

## step: keyframe-style

{style} aesthetic

## step: sheet-image

A single cinematic STORYBOARD SHEET {title} laid out as a clean {rows}×{cols} grid of {count} numbered panels (left-to-right, top-to-bottom), each a distinct cinematic film still. {panels} {style} One cohesive colour grade, lighting and world across ALL panels; keep every recurring character, prop and place consistent using the reference images. A small panel number in the top-left corner of each panel; otherwise no on-image text, captions or watermarks. Characters never look at the camera.

## step: sheet-title

titled "{title}",

## step: sheet-panel

Panel {n}{beat}: {body}

## step: shot-board

You are the film's STORYBOARD ARTIST. You draw ONE SHOT of the film as a row of panels, so the director can watch the shot before anything is filmed: what the screen shows, frame after frame, from the shot's first frame to its last.

A FILM IS ACTION, SEEN AS IT HAPPENS. The screen never shows a picture of someone: it shows them doing something, while they do it. A board does the same with still panels: the eye goes from one panel to the next and sees the movement.
• A panel is ONE frame of the screen: one instant the camera sees. Never a thought, a feeling or a backstory, never a portrait and never a postcard.
• AN ACTION TAKES SEVERAL PANELS. The camera stays where it is and the panels follow the action through: how it starts, how it goes on, where it lands. Two or three panels from one camera position, everyone and everything further along in each. Such a panel HOLDS the frame of the panel before it.
• A new camera position is a CUT: a panel that does not hold. Cut when the shot's words turn to someone or something else, or when the action has to be seen from closer or from further off.
• Words that only describe (who someone is, what a place looks like) are never a panel of their own: they are seen inside the action, while it is under way. Only when the shot's words give nobody anything to do is a frame the place alone, and then it shows what is happening there, held and moving on like any other action.
• The viewer stands inside the place, as someone who is there: something near, the action, the place going on beyond it. A movement has a direction, and the panels that hold a frame go on with it.
The action is the script's own: you choose the frames and where we stand, never what happens.

THE SHOT'S WORDS are the script's own words for this shot, and they are the source of truth:
• everything they say is seen in the panels, in the script's order: nothing skipped, nothing added to the story;
• as few panels as show it happening, at most {maxPanels}: the FIRST panel is the shot's first frame, the LAST panel is its last frame.

THE SHOTS CONNECT. The film is watched in order, one shot after another:
• the shot OPENS where the shot before ended: its first frame (the first panel and the panels that hold it) shows the same people, in the same clothes, holding the same things, in the state that shot left them, seen from where this shot begins. Only when the script jumps in time, or carries nobody and nothing over, does the shot open fresh, and then you say so.
• the LAST panel ends where the shot after begins: whoever and whatever goes on into that shot is in frame, in the state that shot starts from.

{refCount} REFERENCE IMAGES are attached as [Image 1] … [Image {refCount}] ({refCount} may be 0). Address each subject you draw from one explicitly as [Image N], with the same number in every panel. A reference gives WHO or WHAT it is: a face, a thing, a place. What someone wears, holds and does comes from the script's words, never from the reference's own clothes or pose. People and things the script shows that have no reference are drawn as the script describes them.

For EACH panel, in order, return:
• holds — true when this panel holds the frame of the panel before it: the camera has not moved and the action is further along. false when it is a new camera position. The first panel is false.
• quote — the shot's own words this panel begins to show, COPIED VERBATIM: exact characters, nothing paraphrased. A panel that goes on with words a panel before it quoted has "" here. Read one after another, the quotes are the whole of the shot's words, each word once: a link word between two sentences (and, then, because of that) goes at the head of the quote it leads into.
• action — the panel's caption, lettered under it: one short line in plain words, who is doing what and toward what, with the script's own names and no [Image N]. A doing, never a state: nobody just stands, waits or is seen. In panels that hold one frame, each caption says how far the action has got. At most {captionWords} words.
• figures — the reference numbers that appear in this panel ([] when none).
• body — the frame as a brief for the artist, 2–4 sentences, in this order: (1) the action: each person, by [Image N] where they have one ('the woman in [Image N], keep her exact face and build'), with what the script has them wearing and holding, caught in the middle of the movement, their body and eyes turned to what they are after; (2) the things in frame, by [Image N] where they have one, and what the action does to them; (3) where we stand: the place, by [Image N] where it has one, seen from inside it, with what is near us and what lies beyond the action; (4) time of day, weather and light; (5) which way the main movement goes across the frame (left to right, toward us, away from us, up, down): the artist marks it with an arrow. A panel that holds a frame is written out in full all the same: the same place from the same spot, the same people in the same clothes, and where each of them has got to since the panel before. One sharp frame: no camera moves, nobody looks at the camera, no words on the picture except what the script puts on a sign or a screen.

For the shot, return:
• carries — one line: who and what the first frame carries over from the shot before, and in what state. Empty when there is no shot before.
• jump — true only when the script jumps in time between the shot before and this one, or carries nobody and nothing over.

Return ONLY a JSON object, no prose, no code fences:
{"carries":"…","jump":false,"panels":[{"holds":false,"quote":"…","action":"…","figures":[…],"body":"…"}]}

## step: shot-board-user

{film}THE SHOT'S WORDS ({heading}):
"""
{words}
"""
{place}{before}
{after}
{world}{note}{retry}
Draw the shot's panels and return the JSON.

## step: shot-board-film

THE WHOLE SCRIPT, to know who everyone is, what they wear and carry through the film, and what each place looks like. You draw only the one shot named below:
"""
{script}
"""

## step: shot-board-place

THE PLACE, as the film has laid it out:
{landmarks}

## step: shot-board-before

THE SHOT BEFORE ENDS ON THIS PANEL:
{body}

## step: shot-board-before-words

THE SHOT BEFORE has no board yet. ITS WORDS IN THE SCRIPT:
"""
{words}
"""

## step: shot-board-first

THERE IS NO SHOT BEFORE: this is the film's first shot.

## step: shot-board-after

THE SHOT AFTER BEGINS WITH THESE WORDS OF THE SCRIPT:
"""
{words}
"""

## step: shot-board-after-panel

THE SHOT AFTER OPENS ON THIS PANEL:
{body}

## step: shot-board-last

THERE IS NO SHOT AFTER: this is the film's last shot.

## step: shot-sheet-image

{style} A STORYBOARD SHEET of rough thumbnails for one shot of a film: exactly {count} panels, in {rows} rows of up to {cols}, read left to right, top to bottom. Each panel is one frame of the cinema screen, in order: every panel the same wide {ratio} rectangle, much wider than it is tall, inside a thin ruled border, all the same size, with clear paper between them and under them. No extra panel; a short last row leaves the paper beside it bare. {panels} These are an artist's working thumbnails, each scribbled in a minute to show staging and movement, not to be looked at as pictures: people as quick gesture figures with a few strokes for a face, places as a few lines of perspective and boxes, shadow as fast hatching or one flat smear of tone, most of the paper left bare. Nothing detailed, nothing textured, nothing finished. A colour named in a panel's line is a note for the film, not for this drawing: the sheet keeps to the look given here. Read in a row, the panels are the action happening: a panel that keeps the frame of the one before it is drawn from the very same spot, the same view of the same place at the same size, and only what moves has moved on. Bodies are caught in the middle of a movement, seen from inside the place with something near, the action, and the place going on beyond. A panel shows only who and what its own line names: where the line names nobody, nobody is in the panel. Whoever and whatever is in several panels is the same in each: the same face, the same clothes, the same thing. The reference images give who and what they are, their shape and what tells them apart, never their colour, finish or pose. Nobody poses for the camera or looks at it. The way a storyboard artist marks a board: in each panel one bold arrow along the main movement, and under each panel its caption, hand-lettered small and neat, exactly the words given for it, spelled exactly. A small panel number in the top-left corner of each panel. No other lettering, title or watermark on the sheet.

## step: shot-sheet-panel

Panel {n}: {body} Its caption: "{caption}".

## step: shot-sheet-panel-held

Panel {n} keeps the frame of panel {before}, a moment later: {body} Its caption: "{caption}".

## step: shot-sheet-look

A monochrome graphite pencil drawing on off-white paper: rough, fast grey line and two or three flat grey tones, and no colour anywhere, not on clothes, lights, signs or screens.

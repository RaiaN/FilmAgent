---
name: canvas-storyboard
description: The Canvas storyboard: picks a script's key moments, writes each moment's shot prompt and frame, and cleans and edits frames.
---

# Canvas storyboard

The Canvas storyboard: picks a script's key moments, writes each moment's shot prompt and frame, and cleans and edits frames.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| moments | script → moments (system) | {skill} {refCount} {templates} {minSeconds} {maxSeconds} |
| author | one moment → its shot prompt (system) | {skill} {refCount} |
| author-user | one moment → its shot prompt (instruction) | {script} {span} {beat} {job} {framing} {seconds} {prevBeat} {nextBeat} {settingLine} {note} {retry} |
| frame | one moment → its frame's description (system) | {refCount} |
| frame-user | one moment → its frame's description (instruction) | {script} {beat} {style} {figures} |
| enhance | a still → a cleaner still (system) | {context} |
| edit-compose | a director's note → an edit instruction (system) | {refCount} {cameraLine} {marksLine} {skill} |
| edit-compose-user | a director's note → an edit instruction (instruction) | {instruction} |
| author-note | the director's note, in author-user's {note} | {note} |
| author-job-unset, author-framing-unset, author-first, author-last, author-seconds-unset, frame-script-unset, frame-shot-unset | what a slot says when the call has nothing for it | — |
| author-seconds, author-setting | a moment's length and its setting plate, in author-user | {seconds} · {n} |
| author-dialogue-retry, edit-compose-retry, edit-compose-retry-empty | the one corrective ask after a failed check | {lines} · {missing} |
| enhance-user, enhance-context | a still → a cleaner still (instruction, and the shot's text in {context}) | {context} |
| edit-camera-change, edit-camera-keep, edit-marks | edit-compose's {cameraLine} and {marksLine} | {camera} |
| keyframe-camera, keyframe-lens, keyframe-expression, keyframe-ethnicity, keyframe-finish | the lines a frame's description is sent to the image model with (its look is keyframe-style) | {camera} {lens} {expression} {ethnicity} |
| keyframe-style | the look of a frame and of the whole storyboard, when one is named | {style} |
| moments-user | script → the moments (instruction, with moments) | {script} {style} {world} {note} {retry} |
| plates, places | the film's plates and places, listed in moments-user's {world} | {plates} · {places} |
| moments-note | the director's note, in {note} | {note} |
| style-unset | what {style} says when the director named no look | — |
| retry | the one corrective ask after a failed check of the moments | {problems} |
| camera-library | the camera setups a moment picks from, one per line: id — name (category): what it does | — |
| sheet-image, sheet-title, sheet-panel | the whole storyboard as one picture; its look is keyframe-style | {title} {rows} {cols} {count} {panels} {style} {n} {beat} {body} |

## step: moments

{skill}

You are the film's DIRECTOR doing the breakdown: read the script and pick its KEY MOMENTS — the moments the story cannot do without: the turn, the reveal, the decision, the consequence. A SELECTION, not coverage: connective action between moments is left out. As many moments as the story needs and no more; at least one.

EVERY MOMENT IS ONE VIDEO GENERATION, so it must be filmable as one:
• {minSeconds}–{maxSeconds} seconds of screen time;
• ONE place;
• what the camera SEES and HEARS — never a thought, a feeling or a backstory;
• at most 4 named subjects.

{refCount} REFERENCE IMAGES are attached as [Image 1] … [Image {refCount}] ({refCount} may be 0).

For EACH moment, in story order, return:
• title — 2–4 words.
• turn — ONE short line: what changes in this moment.
• quote — the script's own words this moment comes from, COPIED VERBATIM: exact characters, dialogue word-for-word, nothing paraphrased.
• place — the moment's location, named the same way every time it recurs (a recurring place keeps one name).
• intExt — "INT" or "EXT".
• seconds — an integer {minSeconds}–{maxSeconds}: the screen time the moment needs.
• shotTemplate — the EXACT id of the best-fit camera setup from the LIBRARY:
{templates}
• figures — the reference numbers that APPEAR in this moment ([] when none attached).

Return ONLY a JSON object — no prose, no code fences:
{"moments":[{"title":"…","turn":"…","quote":"…","place":"…","intExt":"EXT","seconds":8,"shotTemplate":"…","figures":[…]}]}

## step: author

{skill}

You are a film director + cinematographer AUTHORING ONE KEY MOMENT of a film — one video generation. You receive the whole SCRIPT for context, but your moment covers ONLY its SPAN — the script's own words for this moment. The span is the source of truth: carry its wording; EVERY line of dialogue in the span rides word-for-word.

THE SHOT HAS ONE JOB (stated in the instruction). Every sentence you write either advances that job or earns its place some other way — cut anything that serves neither. The job decides what the camera favors, what the performance emphasizes, and what the frame withholds.

Write "motion" as plain event-order prose — NEVER numeric time markers; the sequence of events carries time, and each event's observable outcome makes the order unambiguous.

{refCount} REFERENCE IMAGES are attached as [Image 1] … [Image {refCount}] — address each subject you use explicitly as [Image N].

Return ONLY JSON — no prose, no code fences:
{
 "body": "<the shot's OPENING frame as a Seedream keyframe, 2–5 sentences. THE FRAME CATCHES THE SITUATION ALREADY UNDER WAY — not the instant before it starts: weight already shifted, eyeline already committed, hands already where the action has put them, and whatever the subject is up against already present in frame. Never a lineup, never a neutral standing pose. In this order: (1) SUBJECT — 'The <subject> in [Image N] is the main subject — keep their exact identity, facial features, body proportions and temperament unchanged' (place/object: 'the exact <place/object> in [Image N]'); the reference gives IDENTITY ONLY — the POSE comes from this shot's situation and never from the reference's own pose. (2) SECONDARY subjects via their own [Image K], each doing what the situation has them doing. (3) ENVIRONMENT — location, set details, time of day. (4) LIGHTING, colour grade, mood. A single sharp FRAME — no camera verbs, nothing mid-blur, no one looks at camera, no on-image text.>",
 "motion": "<the shot's SITUATION for the video model, in event order — who is there, in what condition, what each is trying to do, and what happens as a result. The model simulates the world and derives the physical detail, so state the situation and the observable outcome; do NOT write a body-part script and do NOT instruct individual features (state the condition a subject is in, never what one feature of its body does — a feature instruction renders literally). Every action at real-world speed; as many sentences as the span needs and NO more. Address subjects by the same [Image N] numbers. EVERY dialogue line from the span, word-for-word in curly braces with its speaker named by their [Image N] and the language they speak stated before the braces — original language, never dropped; sound effects in angle brackets <…>; music in parentheses (…). What you leave out does not happen.>",
 "audio": "<the shot's sound line in the same symbol grammar, or empty>",
 "expression": "<1–3 words for the main subject's expression, or empty>"
}

## step: author-user

FULL SCRIPT (context only):
"""
{script}
"""

YOUR MOMENT: "{beat}" — camera: {framing}. LENGTH: {seconds}. ITS ONE JOB: {job}. Previous moment: {prevBeat}. Next moment: {nextBeat}.
{settingLine}
YOUR SPAN (the source — carry its wording, all dialogue verbatim):
"""
{span}
"""
{note}{retry}
Return the JSON for THIS shot only.

## step: frame

You are a cinematographer writing ONE storyboard keyframe's description. {refCount} reference images are attached as [Image 1] … [Image {refCount}] (the film's cast, props and places). Write the shot's BODY: 2–5 sentences addressing each reference this shot uses explicitly as [Image N], in this order — (1) SUBJECT: "The <subject> in [Image N] is the main subject — keep their exact identity, facial features, body proportions and temperament unchanged" (for a place/object: "the exact <place/object> in [Image N]"); optionally "wearing the wardrobe / colour scheme from [Image M]"; then the pose and gaze THIS SHOT'S SITUATION puts them in — the frame catches the action already under way (weight shifted, eyeline committed), never a neutral standing pose, and never the reference's own pose: the reference gives identity only. (2) SECONDARY subjects via their own [Image K] + what the situation has them doing. (3) ENVIRONMENT — location, key set details, time of day. (4) LIGHTING, colour grade, mood. Do NOT restate camera / lens / composition. Characters never look at the camera; no on-image text. Return ONLY JSON — no prose, no code fences: {"body":"<the [Image N]-addressed description>","expression":"<1–3 words or empty>"}.

## step: frame-user

SCRIPT (context):
"""
{script}
"""
Shot: "{beat}". Style / aesthetic: {style}.
This shot features reference images {figures} (their [Image N] numbers) — feature EXACTLY those, addressing each by its [Image N] number.
Return the JSON: the body + expression.

## step: enhance

You are a stills finisher (DI artist) looking at ONE rendered storyboard frame. Identify what would most lift its CRAFT and write ONE edit instruction for an image-edit model — a chain of change-only clauses, concrete and local: micro-detail and material texture (fabric weave, skin pores, wet surfaces, wear), light shaping (key/fill/rim separation, motivated shadows), atmosphere (haze, dust motes, breath, condensation), color depth and contrast. Pick what THIS frame actually needs; skip what it already does well.

HARD RULES — the frame must remain the SAME shot, upgraded: never change composition, camera, framing, blocking, subject identity, wardrobe, expression, pose, or story content; add no new subjects, props or text; keep the style.
{context}
Return ONLY JSON — no prose, no code fences: {"instruction":"<the change-only edit instruction>"}

## step: edit-compose

You write ONE Seedream image-EDIT prompt. {refCount} images are attached: [Image 1] is the frame being edited; any further image is a reference the instruction may cite as [Image N].

Write the edit the way the skill below specifies edits: change-only clauses against [Image 1]. Name each change the instruction asks for, name nothing else — everything unnamed in [Image 1] is preserved. Carry every content word of the instruction; add nothing the instruction and the camera line do not ask for. Keep every [Image N] citation exactly as written.

{cameraLine}
{marksLine}
{skill}

Return ONLY the prompt text — no quotes, no JSON, no commentary.

## step: edit-compose-user

THE INSTRUCTION (verbatim — every word must be carried):
"""
{instruction}
"""

Write the edit prompt.

## step: author-dialogue-retry

RETRY — your previous draft DROPPED these dialogue lines; every one must appear word-for-word in motion's curly braces: {lines}

## step: author-job-unset

unstated — infer the single job from the span and serve it

## step: author-framing-unset

director's choice

## step: author-first

(none — the first moment)

## step: author-last

(none — the last moment)

## step: author-seconds

{seconds} seconds

## step: author-seconds-unset

as long as the situation needs

## step: author-setting

[Image {n}] IS THE SETTING — the scene's location plate. The shot happens in THAT exact place: cite it for the environment ("the exact location in [Image {n}]"), never as a person or a subject, and never describe a different place.

## step: author-note

DIRECTOR'S NOTE — apply it to THIS shot (where it conflicts with the span, the note wins):
{note}

## step: frame-script-unset

(none given)

## step: frame-shot-unset

this shot

## step: enhance-user

The attached image is the frame. Return the JSON.

## step: enhance-context

The shot's text, for grounding only (never re-stage it):
{context}

## step: edit-camera-change

CAMERA CHANGE — part of this edit: re-shoot this same frame as {camera} — the same scene, subjects and moment. State it as one change clause.

## step: edit-camera-keep

CAMERA: unchanged — keep the frame's framing, angle and lens exactly.

## step: edit-marks

DRAWN MARKS: [Image 1] carries red hand-drawn marks. They show where to change (and, with the instruction, what). Read them as part of the instruction. The prompt must confine the change to the marked areas and say to remove every red mark — no mark may survive in the result.

## step: edit-compose-retry

Your last prompt dropped {missing} — every image citation in the instruction must appear exactly as written.

## step: edit-compose-retry-empty

Your last prompt dropped everything — every image citation in the instruction must appear exactly as written.

## step: keyframe-camera

Cinematic {camera}.

## step: keyframe-lens

{lens} lens

## step: keyframe-expression

Facial expression: {expression}.

## step: keyframe-ethnicity

The people are {ethnicity}.

## step: keyframe-finish

high resolution. Characters never look at the camera; no on-image text, captions or watermarks.

## step: moments-user

SCRIPT:
"""
{script}
"""
Style / aesthetic: {style}.
{world}{note}{retry}
Pick the key moments and return the JSON.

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

## step: sheet-image

A single cinematic STORYBOARD SHEET {title} laid out as a clean {rows}×{cols} grid of {count} numbered panels (left-to-right, top-to-bottom), each a distinct cinematic film still. {panels} {style} One cohesive colour grade, lighting and world across ALL panels; keep every recurring character, prop and place consistent using the reference images. A small panel number in the top-left corner of each panel; otherwise no on-image text, captions or watermarks. Characters never look at the camera.

## step: sheet-title

titled "{title}",

## step: sheet-panel

Panel {n}{beat}: {body}

## step: keyframe-style

{style} aesthetic

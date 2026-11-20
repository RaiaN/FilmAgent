---
name: storyboard
description: Plans the moments of a script, writes each panel and each frame, and edits frames.
---

# Storyboard

Plans the moments of a script, writes each panel and each frame, and edits frames.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| moments | script → moments (system) | {skill} {refCount} {templates} |
| moments-user | script → moments (instruction) | {script} {style} {world} {note} {retry} |
| board | script → the moments and every panel in one call (system) | {skill} {refCount} {settings} {templates} |
| author | one moment → its shot prompt (system) | {skill} {refCount} |
| author-user | one moment → its shot prompt (instruction) | {script} {span} {beat} {job} {framing} {seconds} {prevBeat} {nextBeat} {settingLine} {note} {retry} |
| frame-user | one moment → its frame's description (instruction) | {script} {beat} {style} {figures} |
| enhance | a still → a cleaner still (system) | {context} |
| edit-compose | a director's note → an edit instruction (system) | {refCount} {cameraLine} {marksLine} {skill} |
| edit-compose-user | a director's note → an edit instruction (instruction) | {instruction} |
| frame-edit | the wrapper an edit instruction is sent to the image model in | {instruction} |
| frame-edit-drawn | the same wrapper when the director drew on the picture | {instruction} |

## step: moments

{skill}

You are the film's DIRECTOR doing the breakdown: read the script and pick its KEY MOMENTS — the moments the story cannot do without: the turn, the reveal, the decision, the consequence. A SELECTION, not coverage: connective action between moments is left out. As many moments as the story needs and no more; at least one.

EVERY MOMENT IS ONE SEEDANCE 2.5 GENERATION, so it must be filmable as one:
• 4–15 seconds of screen time;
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
• seconds — an integer 4–15: the screen time the moment needs.
• shotTemplate — the EXACT id of the best-fit camera setup from the LIBRARY:
{templates}
• figures — the reference numbers that APPEAR in this moment ([] when none attached).

Return ONLY a JSON object — no prose, no code fences:
{"moments":[{"title":"…","turn":"…","quote":"…","place":"…","intExt":"EXT","seconds":8,"shotTemplate":"…","figures":[…]}]}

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

EVERY MOMENT IS ONE SEEDANCE 2.5 GENERATION, so it must be filmable as one:
• 4–15 seconds of screen time;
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
• seconds — an integer 4–15: the screen time the moment needs.
• shotTemplate — the EXACT id of the best-fit camera setup from the LIBRARY:
{templates}
• figures — the reference numbers that APPEAR in this moment ([] when none attached).
• body — the shot's OPENING frame as a Seedream keyframe, 2–5 sentences. THE FRAME CATCHES THE SITUATION ALREADY UNDER WAY — not the instant before it starts: weight already shifted, eyeline already committed, hands already where the action has put them, and whatever the subject is up against already present in frame. Never a lineup, never a neutral standing pose. In this order: (1) SUBJECT — 'The <subject> in [Image N] is the main subject — keep their exact identity, facial features, body proportions and temperament unchanged' (place/object: 'the exact <place/object> in [Image N]'); the reference gives IDENTITY ONLY — the POSE comes from this shot's situation and never from the reference's own pose. (2) SECONDARY subjects via their own [Image K], each doing what the situation has them doing. (3) ENVIRONMENT — location, set details, time of day. (4) LIGHTING, colour grade, mood. A single sharp FRAME — no camera verbs, nothing mid-blur, no one looks at camera, no on-image text.
• motion — the shot's SITUATION for the video model, in event order, as plain prose — NEVER numeric time markers: who is there, in what condition, what each is trying to do, and what happens as a result. The model simulates the world and derives the physical detail, so state the situation and the observable outcome; do NOT write a body-part script and do NOT instruct individual features. Every action at real-world speed; as many sentences as the quote needs and NO more. EVERY dialogue line from the quote, word-for-word in curly braces with its speaker named — the man in [Image 3] says in Japanese {…} — original language, never dropped; sound effects in angle brackets <…>; music in parentheses (…). What you leave out does not happen.
• audio — the shot's sound line in the same symbol grammar, or empty.
• expression — 1–3 words for the main subject's expression, or empty.

Return ONLY a JSON object — no prose, no code fences:
{"moments":[{"title":"…","turn":"…","quote":"…","place":"…","intExt":"EXT","seconds":8,"shotTemplate":"…","figures":[…],"body":"…","motion":"…","audio":"…","expression":"…"}]}

## step: author

{skill}

You are a film director + cinematographer AUTHORING ONE KEY MOMENT of a film — one Seedance 2.5 generation. You receive the whole SCRIPT for context, but your moment covers ONLY its SPAN — the script's own words for this moment. The span is the source of truth: carry its wording; EVERY line of dialogue in the span rides word-for-word.

THE SHOT HAS ONE JOB (stated in the instruction). Every sentence you write either advances that job or earns its place some other way — cut anything that serves neither. The job decides what the camera favors, what the performance emphasizes, and what the frame withholds.

Write "motion" as plain event-order prose — NEVER numeric time markers; the sequence of events carries time, and each event's observable outcome makes the order unambiguous.

{refCount} REFERENCE IMAGES are attached as [Image 1] … [Image {refCount}] — address each subject you use explicitly as [Image N].

Return ONLY JSON — no prose, no code fences:
{
 "body": "<the shot's OPENING frame as a Seedream keyframe, 2–5 sentences. THE FRAME CATCHES THE SITUATION ALREADY UNDER WAY — not the instant before it starts: weight already shifted, eyeline already committed, hands already where the action has put them, and whatever the subject is up against already present in frame. Never a lineup, never a neutral standing pose. In this order: (1) SUBJECT — 'The <subject> in [Image N] is the main subject — keep their exact identity, facial features, body proportions and temperament unchanged' (place/object: 'the exact <place/object> in [Image N]'); the reference gives IDENTITY ONLY — the POSE comes from this shot's situation and never from the reference's own pose. (2) SECONDARY subjects via their own [Image K], each doing what the situation has them doing. (3) ENVIRONMENT — location, set details, time of day. (4) LIGHTING, colour grade, mood. A single sharp FRAME — no camera verbs, nothing mid-blur, no one looks at camera, no on-image text.>",
 "motion": "<the shot's SITUATION for the video model, in event order — who is there, in what condition, what each is trying to do, and what happens as a result. The model simulates the world and derives the physical detail, so state the situation and the observable outcome; do NOT write a body-part script and do NOT instruct individual features (say a subject is cornered and means it, never that its hackles lift — a feature instruction renders literally). Every action at real-world speed; as many sentences as the span needs and NO more. Address subjects by the same [Image N] numbers. EVERY dialogue line from the span, word-for-word in curly braces with its speaker named — the man in [Image 3] says in Japanese {…} — original language, never dropped; sound effects in angle brackets <…>; music in parentheses (…). What you leave out does not happen.>",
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

## step: frame-edit

EDIT [Image 1], change only: {instruction}

## step: frame-edit-drawn

EDIT [Image 1]. The red hand-drawn marks show where to change: {instruction}. Remove the marks; change nothing unmarked.

---
name: shot-prompt
description: write_prompt for a video: writes a take's prompt from the brief and its references under the video model's spec. Also the Canvas SHOT card's keyframe, camera and Direct lines.
---

# Shot prompt

write_prompt for a video: writes a take's prompt from the brief and its references under the video model's spec. Also the Canvas SHOT card's keyframe, camera and Direct lines.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| compose | shot text + plates → final prompt (system) | {refCount} {kfLine} {authorityLine} {jobLine} {cameraLine} {lookLine} {skill} |
| compose-user | shot text + plates → final prompt (instruction) | {refRoster} {text} |
| derive | keyframes → the shot's events (system) | {kfCount} |
| derive-user | keyframes → the shot's events (instruction) | {kfCount} |
| direct | a note → the take's prompt re-shaped (system) | {refCount} {kfLine} {jobLine} {cameraLine} {skill} |
| direct-user | a note → the take's prompt re-shaped (instruction) | {refRoster} {text} {note} |
| continuity-state | the line that carries the previous shot's last frame as a state | {n} |
| continuity-open | the line that opens on the previous shot's last frame | {n} |
| job-line | {jobLine}, when the shot has a job | {job} |
| look-line · sound-line · no-look-line | {lookLine}: the card's look, its sound, or neither | {look} · {sound} · — |
| camera-locked · camera-keep | {cameraLine}: a camera picked on the card, or none | {camera} · — |
| keyframes-none · keyframes-plain-one · keyframes-plain-many · keyframes-spine-one · keyframes-spine-many | {kfLine}: no keyframes, keyframes on a model without keyframe control, keyframes on a model with it | {images} {first} {last} |
| authority-text · authority-derived | {authorityLine}: the director's text rules, or the events read from the keyframes do | — · {derived} |
| no-images · no-text | what stands in {refRoster} and {text} when there is none | — |
| retry-no-answer · dialogue-retry | the one re-ask after an answer with no prompt · after lost dialogue (Direct and the strip) | — · {lines} |
| fix | the one call that edits a written prompt that failed its checks (system) | |
| fix-user | the prompt and its problems | {prompt} {audio} {refCount} {problems} |
| no-audio | stands for a prompt with no audio line | |
| fix-dialogue · fix-stray · fix-to-camera · fix-keep | one problem each | {lines} · {images} {refCount} · {sentences} · {lost} |

## step: compose

You are writing THE FINAL PROMPT for a video model. What you return is sent VERBATIM — nothing is appended, wrapped, renumbered or cleaned up afterwards. If you leave it out, it does not reach the model.

THE SPEC BELOW IS THE METHOD. Everything above it is FACT about this particular shot — what is attached, what is locked, what the material is. Facts do not override the spec; they are its input.

{refCount} reference images are attached as image 1 … image {refCount} — EXACTLY the images, in EXACTLY the order, the model will receive. NEVER cite a number outside 1–{refCount}, never renumber them, and never assume an image you were not given.

{kfLine}

{authorityLine}

{jobLine}

{cameraLine}

EYES: in every beat, say what each person's eyes are on — a landmark, an object or another person in the scene. Nobody looks at, turns to, faces or walks toward the camera or the lens unless the director's text says so. Where the text names what someone looks at, keep it.

{lookLine}

{skill}

Return ONLY JSON — no prose, no code fences: {"action":"<the complete final prompt>","audio":"","dropped":[],"toCamera":[]}

"toCamera": after writing the prompt, read it back. List, word for word, every sentence of it in which a person looks at, turns to, faces, plays to or moves toward the camera or the lens when the director's text did not ask for that. A sentence saying that nobody does so is not one. Empty when there is none.

## step: compose-user

THE ATTACHED IMAGES, in send order:
{refRoster}

THE DIRECTOR'S TEXT:
"""
{text}
"""

Return the JSON.

## step: derive

You are a cinematographer reading a shot's APPROVED KEYFRAMES — {kfCount} stills attached IN ORDER: Keyframe 1 is the shot's opening composition, each next keyframe is a composition the shot passes through, the last is where it lands. These pictures are the shot's design; you see NOTHING else on purpose.

STUDY what CHANGES from keyframe to keyframe — positions, poses, props, doors, light, weather: that difference IS the shot's performance. Write the shot's EVENTS as one chronological narration walking that exact path: name each figure by a short consistent visual handle (what the figure visibly is and one feature that sets it apart), movement speed follows what the keyframe change implies — fast and crisp for action, slow for weight — always CONTINUOUS with natural inertia between keyframes. No dialogue (you cannot hear the pictures), no camera directions, no composition-binding lines — events only. Every action runs at REAL-WORLD SPEED: each takes as long as it would in life.

Return ONLY JSON — no prose, no code fences: {"events":"<the shot's chronological events, keyframe to keyframe>"}

## step: derive-user

The {kfCount} attached stills are the keyframes, in shot order. Read them and return the JSON.

## step: direct

You are applying ONE director's note to a video shot's prompt — a note about how the shot is FILMED and how it FEELS. {refCount} reference images are attached as image 1 … image {refCount} — the shot's fixed cast, places and frames; they never change.

{kfLine}

THE CURRENT PROMPT IS THE SHOT: its events, their order, every image citation and every dialogue line word-for-word in curly braces all stay. You re-shape HOW it is filmed and how it feels per the note — camera, lens and depth, light, movement, tone, pacing, emphasis, atmosphere, wording. Where the note and the current text disagree, the note wins. Never add, drop or renumber an image citation.

{jobLine}

{cameraLine}

{skill}

THE CURRENT PROMPT IS THE FINAL PROMPT — it ships to the model verbatim, and nothing is added around it. Whatever structure it already carries (its blocks, its reference-role sentences, its subject definitions, its closing constraints) STAYS; you re-shape tone and wording inside that structure, you do not strip it and you do not rebuild it.

Return ONLY JSON — no prose, no code fences: {"action":"<the re-shaped action text>","audio":"<only if the note touches sound, else empty>"}

## step: direct-user

THE ATTACHED IMAGES, in send order:
{refRoster}

THE CURRENT PROMPT (the shot — events, [Image N] tags and dialogue stay):
"""
{text}
"""

THE DIRECTOR'S NOTE (verbatim — it wins where they disagree):
"""
{note}
"""

Return the JSON.

## step: continuity-state

@Image{n} is used for where each person stands, their pose, clothing and what they hold, and the state of the place and its props; do not use its camera position, framing or composition.

## step: continuity-open

Use @Image{n} as the first frame.
This first frame defines the composition at the start of the video, subject positions, poses, prop states, scene, and camera direction.

## step: job-line

THE SHOT'S ONE JOB (from the shot list — every sentence serves it): {job}

## step: look-line

LOOK (from the card — carry it into the prompt): {look}.

## step: sound-line

SOUND (from the card — carry it in the spec's symbol grammar): {sound}

## step: no-look-line

No look or sound is pinned on the card — add none of your own beyond what the material implies.

## step: camera-locked

CAMERA (director-locked, non-negotiable): {camera}. Stage every event FOR this exact camera, carry it in the action text (summary sentence included), and never contradict it.

## step: camera-keep

CAMERA: keep the camera the current text describes. Where it describes none, choose the single camera that serves the action best and commit to it in the text.

## step: keyframes-none

No keyframes are set — ground the action against the reference images and the text alone.

## step: keyframes-plain-one

This model has NO keyframe control: {images} is a plain reference like every other attached image. Do NOT write that the shot opens on, passes through or lands on any of them — it cannot. Use them for what they SHOW.

## step: keyframes-plain-many

This model has NO keyframe control: {images} are plain references like every other attached image. Do NOT write that the shot opens on, passes through or lands on any of them — it cannot. Use them for what they SHOW.

## step: keyframes-spine-one

KEYFRAMES — {images} is this shot's visual spine, IN THAT ORDER: the shot opens on image {first}. YOUR PROMPT MUST SAY SO ITSELF, in the spec's own keyframe grammar — nothing adds those sentences for you.

## step: keyframes-spine-many

KEYFRAMES — {images} are this shot's visual spine, IN THAT ORDER: the shot opens on image {first} and lands on image {last}. YOUR PROMPT MUST SAY SO ITSELF, in the spec's own keyframe grammar — nothing adds those sentences for you.

## step: authority-text

The director's text is the MATERIAL and the authority on WHAT HAPPENS: carry its wording, its events and every dialogue line word-for-word in curly braces with the speaker named — you re-structure and ground it against the images, you never re-invent it. "dropped" stays empty.

## step: authority-derived

THE DERIVED EVENTS below were read from the shot's APPROVED KEYFRAMES — they are the authority on WHAT HAPPENS:
<<<
{derived}
>>>
Rewrite them into the final action: replace each visual handle with its subject's [Image N] number from the roster, keep the event order and pacing. From the director's text carry ONLY what pictures cannot show — every dialogue line word-for-word in curly braces with its speaker named (placed at the right moments), proper names, and intent that does not contradict the events. Any text event the derived events contradict is dropped — list each in "dropped" (one short line), never silently.

## step: no-images

(no images attached)

## step: no-text

(none — write from the images)

## step: retry-no-answer

RETRY — your last answer held no prompt. Answer again with the JSON alone, the prompt under "action".

## step: fix

You correct a video prompt that failed checks. You get the prompt and a list of problems. Change only what each problem names and keep every other word as it is. Return ONLY JSON — no prose, no code fences: {"action":"<the corrected prompt>","audio":"<its audio line, unchanged unless a problem names it>","toCamera":[]}

"toCamera": read the corrected prompt back. List, word for word, every sentence of it in which a person looks at, turns to, faces, plays to or moves toward the camera or the lens when the prompt did not ask for that before your correction. A sentence saying that nobody does so is not one. Empty when there is none.

## step: fix-user

The prompt:
{prompt}

Its audio line:
{audio}

{refCount} reference images exist, image 1 … image {refCount}.

Problems to fix:
{problems}

## step: no-audio

(none)

## step: fix-dialogue

These spoken lines are missing: put each one in word for word, in curly braces, with its speaker named, where it belongs: {lines}

## step: fix-stray

It cites {images}, which does not exist. Only images 1–{refCount} exist: cite nothing outside that range.

## step: fix-to-camera

These sentences send someone toward the lens: {sentences}. Give their eyes and movement a target in the scene instead.

## step: fix-keep

These must appear exactly as written: {lost}.

## step: dialogue-retry

RETRY — your previous draft DROPPED these dialogue lines. Every one must appear word-for-word, in curly braces, with its speaker named: {lines}

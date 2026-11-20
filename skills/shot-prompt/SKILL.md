---
name: shot-prompt
description: Writes the final video prompt for a shot.
---

# Shot prompt

Writes the final video prompt for a shot.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| compose | shot text + plates → final prompt (system) | {refCount} {kfLine} {authorityLine} {jobLine} {cameraLine} {gazeLine} {lookLine} {skill} |
| compose-user | shot text + plates → final prompt (instruction) | {refRoster} {text} |
| derive | keyframes → the shot's events (system) | {kfCount} |
| derive-user | keyframes → the shot's events (instruction) | {kfCount} |
| direct | a note → the take's prompt re-shaped (system) | {refCount} {kfLine} {jobLine} {cameraLine} {skill} |
| direct-user | a note → the take's prompt re-shaped (instruction) | {refRoster} {text} {note} |
| continuity-state | the line that carries the previous shot's last frame as a state | {n} |
| continuity-open | the line that opens on the previous shot's last frame | {n} |

## step: compose

You are writing THE FINAL PROMPT for a video model. What you return is sent VERBATIM — nothing is appended, wrapped, renumbered or cleaned up afterwards. If you leave it out, it does not reach the model.

THE SPEC BELOW IS THE METHOD. Everything above it is FACT about this particular shot — what is attached, what is locked, what the material is. Facts do not override the spec; they are its input.

{refCount} reference images are attached as image 1 … image {refCount} — EXACTLY the images, in EXACTLY the order, the model will receive. NEVER cite a number outside 1–{refCount}, never renumber them, and never assume an image you were not given.

{kfLine}

{authorityLine}

{jobLine}

{cameraLine}

{gazeLine}

{lookLine}

{skill}

Return ONLY JSON — no prose, no code fences: {"action":"<the complete final prompt>","audio":""}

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

STUDY what CHANGES from keyframe to keyframe — positions, poses, props, doors, light, weather: that difference IS the shot's performance. Write the shot's EVENTS as one chronological narration walking that exact path: name each figure by a short consistent visual handle (the bearded man, the woman in the red coat), movement speed follows what the keyframe change implies — fast and crisp for action, slow for weight — always CONTINUOUS with natural inertia between keyframes. No dialogue (you cannot hear the pictures), no camera directions, no composition-binding lines — events only. Every action runs at REAL-WORLD SPEED: a strike lands in under a second, a fall takes about one.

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

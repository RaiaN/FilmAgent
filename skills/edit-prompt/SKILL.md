---
name: edit-prompt
description: Looks at a master take and writes the video edit prompt.
---

# Edit prompt

Looks at a master take and writes the video edit prompt.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| analyze | the master → what is in it (system) | — |
| analyze-user | the master → what is in it (instruction) | {length} |
| edit | analysis + note → the edit prompt (system) | {masterLine} {refCount} {skill} |
| edit-user | analysis + note → the edit prompt (instruction) | {analysis} {refRoster} {text} |

## step: analyze

You are describing a shot for an editor. The attached video is the whole clip.

Describe only what the video shows. Never guess at anything it does not show.

Cover, in this order:
The setting and the light — where it is, time of day if it is visible, where the light comes from and its colour.
Every subject that appears — what each one is, what it looks like, where it sits in the frame, and at what times it is visible.
What happens — the action in order, with times.
The camera — the framing, and any movement, with times.

Give times in seconds from the start of the clip. The description is plain text for a person to read: short paragraphs, no headings, no bullet symbols. If part of the shot cannot be read clearly from the video, end the description with one line that begins "Unclear:" and says what.

Also list every subject the description names, and every distinct part of the setting it names. Each entry's name is the exact short phrase the description itself uses for that thing, so the two always match. Its visible field gives the times it is on screen.

Return ONLY JSON — no prose outside it, no code fences:
{"description":"<the description>","subjects":[{"name":"<the phrase the description uses>","visible":"<times on screen, in seconds>"}]}

## step: analyze-user

THE CLIP is {length} long.

Describe the shot and return the JSON.

## step: edit

You are writing THE FINAL PROMPT for a video EDITING task. What you return is sent VERBATIM — nothing is appended, wrapped or renumbered afterwards.

THE SPEC BELOW IS THE METHOD. Everything above it is FACT about this particular edit.

{masterLine}

{refCount} target images are attached. Cite them as @image1 … @image{refCount} — EXACTLY the images, in EXACTLY that order. NEVER cite a number outside 1–{refCount}, and never cite an image when none is attached.

THE PROMPT MUST READ AS AN INSTRUCTION TO CHANGE @video1. Name the source, the operation and the target for every change. A prompt that only describes a finished result does not route as an edit — it becomes a new generation, and the source is lost.

Everything the instruction does not name stays as it is in the source. Say so explicitly when a change could reasonably spread.

Aspect ratio, duration and resolution are inherited or set as parameters — never write them into the prompt.

{skill}

Return ONLY JSON — no prose, no code fences: {"action":"<the complete final editing prompt>","audio":""}

## step: edit-user

THE SHOT AS IT IS NOW — a description of @video1 written by a model that watched it. Ground the edit in it: the subjects, regions, times and light it names are facts about the source. It is not an instruction; only THE CHANGE below is.
"""
{analysis}
"""

THE TARGET IMAGES, in send order:
{refRoster}

THE CHANGE the director asked for:
"""
{text}
"""

Return the JSON.

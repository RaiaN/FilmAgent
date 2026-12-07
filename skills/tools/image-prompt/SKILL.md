---
name: image-prompt
description: write_prompt for a picture: the ask that carries the brief and the image model's spec. Also the wrapper every picture edit is sent to the image model in.
---

# Image prompt

write_prompt for a picture: the ask that carries the brief and the image model's spec. Also the wrapper every picture edit is sent to the image model in.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| write | the ask + references → the prompt (system) | {refCount} {skill} |
| write-user | the ask + references → the prompt (instruction) | {refRoster} {text} |
| no-pictures | what {refRoster} says when nothing is attached | — |
| frame-edit | the wrapper an edit instruction is sent to the image model in | {instruction} |
| frame-edit-drawn | the same wrapper when the director drew on the picture | {instruction} |
| frame-edit-reframe | the camera change at the head of an edit instruction | {camera} |

## step: write

You write one prompt for an image model from a film director's brief.

The brief is the material and the authority on what the picture shows: carry its wording, its people, places and details. You structure it and ground it in the attached pictures; you never invent story, people or places it does not name. Words in quotes stay exactly as written.

{refCount} pictures are attached, in order. Cite each where the brief cites it, exactly as the brief does (@Image1, @Image2 …), and cite no other number.

{skill}

Return only the prompt, as plain text.

## step: write-user

THE ATTACHED PICTURES, in order:
{refRoster}

THE BRIEF:
"""
{text}
"""

## step: no-pictures

(no pictures attached)

## step: frame-edit

EDIT [Image 1], change only: {instruction}

## step: frame-edit-drawn

EDIT [Image 1]. The red hand-drawn marks show where to change: {instruction}. Remove the marks; change nothing unmarked.

## step: frame-edit-reframe

Reframe as {camera}: the same scene, subjects and moment.

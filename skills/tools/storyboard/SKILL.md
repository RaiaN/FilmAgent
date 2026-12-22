---
name: storyboard
description: Draws a shot's storyboard, one frame at a time: from its blockout, each rendered frame drawn again in the board's look keeping its camera and staging; with no blockout yet, each beat of its shot list drawn from its words.
---

# Storyboard

Draws a shot's storyboard from its blockout. FilmBlock renders the frames of its cameras; code puts them on a sheet with their panel names. Each frame is then drawn again in the board's look, with the plates of the people and things in it, and code puts those on a second sheet. The blockout plans the shot; the board draws it and plans nothing.

A shot with no blockout yet is drawn from its shot list: one frame per beat, from the beat's view, people, action and eyes, with the plates of who is seen and the place.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| frame-look | one rendered frame drawn again as a storyboard frame | {look} {shapes} {place} {action} {note} |
| frame-action | what happens in the frame: the text of its beat | {action} |
| frame-shape-plated, frame-shape-named | who or what a shape in the frame is: with its plate, or by name | {shape} {name} {n} |
| frame-side-front, -back, -left, -right | the side a person shows in the frame | {name} |
| frame-people · frame-nobody | everyone the frame shows, counted by code | {count} {names} · — |
| frame-figure · frame-thing | the form of a shape: a person's, or anything else's | {color} |
| frame-place-plated, frame-place-named | the place: with its plate, or by name | {title} {n} |
| frame-note | the director's note, in frame-look | {note} |
| beat-look | one beat of a shot with no blockout, drawn from its words | {look} {camera} {people} {place} {action} {eyes} {note} |
| beat-camera, beat-action, beat-eyes | the beat's view, what happens, what the eyes are on | {camera} {action} {eyes} |
| beat-person-plated | who a person in the beat is, with their plate | {name} {n} |
| frame-pencil | the look a board is drawn in when the director named none: a marker thumbnail | — |
| frame-style | the look, when the director named one | {style} |

## step: frame-look

{look} [Image 1] is a rough frame of one shot of a film: a plain 3D scene with coloured shapes standing in for people and things. Draw this very frame again as a finished storyboard frame. Keep exactly what [Image 1] holds: the camera's position, height and lens, the framing and the horizon, where each person stands, which way they face and how big they are in the frame, where each object stands. Only how things look changes. {shapes} A colour of a shape in [Image 1] only says which shape is who. {place} {action} Nobody looks at the camera. No text, caption, title, numbers, arrows, lines, labels or border in the frame. {note}

## step: frame-shape-plated

The {shape} is {name}, as in [Image {n}].

## step: frame-shape-named

The {shape} is {name}.

## step: frame-side-front

{name} is seen from the front.

## step: frame-side-back

{name} is seen from behind, face hidden.

## step: frame-side-left

{name} is seen from the side, facing left.

## step: frame-side-right

{name} is seen from the side, facing right.

## step: frame-people

People to draw, {count} in all and nobody else: {names}.

## step: frame-nobody

Nobody is in this frame, also when what happens names someone.

## step: frame-figure

{color} figure

## step: frame-thing

{color} shape

## step: frame-place-plated

The place is {title}, as in [Image {n}]: its ground, its surroundings and its light.

## step: frame-place-named

The place: {title}.

## step: frame-action

What happens in this frame: {action} These words are for poses only. Where they and [Image 1] differ on who is in the picture, where someone stands or which side of a thing they are on, [Image 1] is right.

## step: frame-note

The director's note on this drawing: {note}

## step: beat-look

{look} Draw one frame of a shot of a film as a storyboard frame, seen from inside the place. {camera} {people} {place} {action} {eyes} Nobody looks at the camera. No text, caption, title, numbers, arrows, lines, labels or border in the frame. {note}

## step: beat-camera

The camera: {camera}

## step: beat-action

What happens in this frame: {action}

## step: beat-eyes

Their eyes are on {eyes}.

## step: beat-person-plated

{name} is as in [Image {n}].

## step: frame-pencil

A storyboard thumbnail in one black felt-tip marker on white paper: very few bold strokes, simplified figures with oval heads and no facial detail beyond a nose direction, the place as a handful of lines. No shading, no colour, no detail: every person and thing is drawn in the same black line.

## step: frame-style

{style} aesthetic

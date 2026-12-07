---
name: storyboard
description: Draws a shot's storyboard from its FilmJam layout, one frame at a time: each frame rendered from the layout is drawn again in the board's look, keeping its camera and staging.
---

# Storyboard

Draws a shot's storyboard from its FilmJam layout. The layout renders every camera's frames; code puts them on a sheet with their panel names. Each frame is then drawn again in the board's look, with the plates of the people and things in it, and code puts those on a second sheet. The layout plans the shot; the board draws it and plans nothing.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| frame-look | one rendered frame drawn again as a storyboard frame | {look} {shapes} {place} {note} |
| frame-shape-plated, frame-shape-named | who or what a shape in the frame is: with its plate, or by name | {shape} {name} {n} |
| frame-thing | the form of a shape that goes by its own name | {color} |
| frame-place-plated, frame-place-named | the place: with its plate, or by name | {title} {n} |
| frame-note | the director's note, in frame-look | {note} |
| frame-pencil | the look a board is drawn in when the director named none | — |
| frame-style | the look, when the director named one | {style} |

## step: frame-look

{look} [Image 1] is a rough frame of one shot of a film: a grey world with plain coloured shapes standing in for people and things. Draw this very frame again as a finished storyboard frame. Keep exactly what [Image 1] holds: the camera's position, height and lens, the framing and the horizon, where each person stands, which way they face and how big they are in the frame, where each object stands. Only how things look changes. {shapes} {place} Nobody looks at the camera. No text, numbers, arrows, lines, labels or border in the frame. {note}

## step: frame-shape-plated

The {shape} is {name}, as in [Image {n}].

## step: frame-shape-named

The {shape} is {name}.

## step: frame-thing

{color} shape

## step: frame-place-plated

The place is {title}, as in [Image {n}]: its ground, its surroundings and its light.

## step: frame-place-named

The place: {title}.

## step: frame-note

The director's note on this drawing: {note}

## step: frame-pencil

A monochrome graphite pencil storyboard frame on off-white paper, an artist's working drawing: loose confident line, people as gesture figures with a few strokes for a face, the place as a few lines of perspective, shadow as fast hatching, much of the paper left bare. No colour anywhere: a colour named here only says which shape is who.

## step: frame-style

{style} aesthetic

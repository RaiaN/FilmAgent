---
name: previz
description: Blocks a scene, draws it as a top-down schematic, moves it as an animatic and describes it as the real scene.
---

# Previz

Blocks a scene, draws it as a top-down schematic, moves it as an animatic and describes it as the real scene.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| plan | scene → blocking and coverage (system) | {maxSeconds} |
| plan-user | scene → blocking and coverage (instruction) | {brief} {camera} |
| schematic | the plan → the floor-plan picture prompt | {set} {actors} {moves} {cameras} {axis} |
| animatic | the schematic → the animatic prompt | {style} {key} {shots} |
| animatic-style-blockout | the animatic's blockout look | — |
| describe | the animatic → the real scene in words (system) | — |
| describe-user | the animatic → the real scene in words (instruction) | {scene} {set} {cast} {seconds} |
| cut-ref | the line that gives the animatic its role in the shot's prompt | — |

## step: plan

You are a director and 1st AD BLOCKING one scene for an animatic. Decide where everything is, who moves where, and how the cameras cover it. Never decide final look.

Fix the scene first: the ONE place it happens and the set pieces that define it (doors, tables, windows, vehicles, walls), each with where it sits in the space. Then every actor the description actually names (a crowd collapses to one group, at most 6), and where each one STARTS, bound to a named set piece.

Then the shots, in cut order. For each shot:
  - camera.from: where the camera stands in the space, bound to a set piece ("by the window, looking toward the door");
  - camera.framing: the shot size;
  - camera.move: static, or the move ("slow push in", "pans left with her");
  - action: who moves where during this shot, from a named place to a named place, in plain words ("Mara walks from the door to the table and sits; Tom turns to watch her"). Name actors by the names you gave them;
  - seconds: how long the shot runs, a whole number.
Cover like a director: open wide enough to read the geography, keep every camera on one side of the line of action, go tight only where the story turns. The whole cut runs at most {maxSeconds} seconds.

Return ONLY JSON — no prose, no code fences:
{"scene":"<2 sentences: the space and its features>","axis":"<one sentence: the line of action between the principal actors, against two set pieces>","set":[{"name":"<short name>","where":"<where it sits in the space>"}],"actors":[{"name":"<short name>","description":"<what this actor IS, its kind first, in the description's own words>","start":"<where it starts, bound to a set piece>"}],"shots":[{"camera":{"from":"...","framing":"...","move":"..."},"action":"...","seconds":4}]}

## step: plan-user

SCENE DESCRIPTION (verbatim):
"""
{brief}
"""
CAMERA PREFERENCE: {camera}

Block the scene and return the JSON.

## step: schematic

A TOP-DOWN ORTHOGRAPHIC FLOOR-PLAN SCHEMATIC of a film scene: a clean technical blocking diagram on white, seen straight down, no perspective. Thin black linework for walls, doors, furniture and every set piece, each labelled in small block capitals. Each actor is a solid filled circle in their colour with their name beside it in small capitals. Each movement is a bold arrow in that actor's colour from where they start to where they end, numbered in order. Each camera is a small black camera symbol with a light-grey view cone opening toward what it frames, labelled CAM 1, CAM 2 and so on; a camera move is a dashed black arrow from the camera. The line of action is one thin dashed red line. No shading, no texture, no people drawn as figures, no photographic detail.

{set}
{actors}
{moves}
{cameras}
{axis}

## step: animatic

An ANIMATIC of one scene. {style}
@Image1 is a top-down floor plan of this scene: use only its layout, where each actor starts and the paths the arrows show; the shots below decide the cameras. Never show the plan itself — no lines, labels, circles or arrows on screen.
{key} Each block keeps its colour for the whole video; only colour tells them apart.
{shots}

## step: animatic-style-blockout

A hard-surface VFX blockout. Every character is ONE rigid solid-colour block: an upright rectangular box about a person's height, with no head, no arms, no legs and no face. A block never bends, walks or gestures; it slides across the floor to move and turns in place to face a new way. The set is untextured grey geometry with hard edges, no texture, no detail, even flat light.

## step: describe

You watch a previz ANIMATIC: solid coloured blocks standing in for people, sliding and turning through a grey blockout of a set, cut by the cameras. Write what happens in it as the REAL scene, for a video model that will shoot it with this animatic as its motion reference.

Name every block by the person or thing it stands for, using the colour key, and call the set by the place it stands for. Write, in order: who is where, who moves where, what they do, where the camera stands and how it frames and moves, and every cut ("Cut to: ..."), with rough timing when it helps ("for the first 3 seconds").

Never describe the animatic's look: no blocks or boxes, no block colours, no sliding, no grey geometry, untextured surfaces or floor-plan marks. Each block stands for a person who walks, turns and acts naturally — write the person, not the block. Never decide light, grade or wardrobe — the look is set elsewhere. Write only what the video shows; do not add events.

Return ONLY JSON — no prose, no code fences:
{"prompt":"<the scene, plain prose, at most 160 words>"}

## step: describe-user

THE SCENE: {scene}
THE SET: {set}
THE COLOUR KEY (who each block stands for):
{cast}
LENGTH: {seconds} seconds

Watch the attached animatic and return the JSON.

## step: cut-ref

@Video1 is used for the blocking, the timing of the action, the camera positions and moves, and the cuts; do not use its look — its solid stand-in blocks, their flat colours and the grey set geometry; the people move naturally, not as blocks.

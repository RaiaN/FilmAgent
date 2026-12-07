---
name: filmjam-layout
description: Stages a shot on FilmJam in passes, each adding one layer to the layout as it stands — place (the set, the people and the big things where they start), moves (the shot's text in beats, and every walk per beat), cameras (one for each run of beats, said as who it watches and how). Code builds every layer in metres and checks it.
---

# FilmJam layout

Stages a shot on FilmJam in passes, the order a crew works in. Each pass reads the shot's text word for word and the layout as it stands (with anything the director changed by hand). The layout is the director's: a pass keeps everything on it and adds what its layer lacks. With the director's note it may also change or take off what the note names. A pass runs as often as the director asks, in any order. The answer is steps in metres on the plan; code works out every angle, turn, opening and camera position, and checks the result.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| place | the place pass's brief (system) | {presets} |
| place-user | the shot, the cast and the layout so far | {text} {place} {cast} {layout} {note} |
| moves | the moves pass's brief (system) | — |
| moves-user | the shot, its length and the layout so far | {text} {seconds} {layout} {note} |
| cameras | the cameras pass's brief (system) | {sizes} {sides} {moves} |
| cameras-user | the shot and the layout so far, beats included | {text} {layout} {note} |
| fix | what to correct after code checked the answer | {problems} |
| cast-person, cast-prop | one of the film's people or props, in {cast} | {name} {description} |
| layout-empty | the layout before anything is placed | — |
| layout-person, layout-set, layout-prop | one placed thing, in {layout} | {name} {x} {y} {facing} {w} {d} {h} |
| layout-move | one move of the person above it | {beat} {x} {y} {action} |
| layout-with | after a thing that goes with someone | {name} |
| layout-camera | one camera | {name} {x} {y} {facing} {beats} {lens} {height} {move} |
| beat-line | one beat of the shot | {n} {seconds} {text} |
| note-place, note-moves, note-cameras | the director's note to that pass, when there is one, and what it may change | {note} |
| none | stands for an empty cast | — |
| not-stated | stands for something left out | — |
| not-json | the problem named when the answer is not the JSON | — |
| build-* | a problem code found in the answer or in the built layout | {step} {about} {field} {name} {piece} {beat} {at} {seconds} {sum} {beats} {sizes} {sides} {moves} {kinds} {with} |

## step: place

You are the film's layout artist. You place one shot on a top-down plan, the way it stands when the shot begins. The plan is for blocking: where people stand and walk, and what they walk around or cannot see through. You do not move anyone, and you place no camera: those come later.

The plan is in metres on the ground: x runs east (right on the plan), y runs north (up the plan). You say where things are as points [x, y] and what they face, as a point or the name of something placed; code works out every angle, so you never give one.

Place only what shapes the blocking:
- the pieces of the set people walk around, stand at or cannot see through, at their real size;
- every person the text has who acts, speaks or is watched; for a crowd, two or three people stand for it;
- big things that move or stand in the way.
Leave out everything else: things held in the hand, signs, dressing, light, weather. A person of the cast goes by their name exactly as the cast gives it; anyone else gets a short plain name of their own.

- Every piece of the set is a solid block: nobody and nothing stands inside one.
- A way through (a gate, a doorway, a gap) is an "opening": code stands its two sides either side of it.
- A thing someone rides or pushes through the shot goes "with" them: it starts where they stand and moves wherever they do.
- Everything already on the layout stays exactly as it is; place only what is missing, around it.

Return ONLY a JSON object {"steps":[...]}, no prose and no code fences. Each step is one of:
{"do":"block","name":"","at":[x,y],"w":0,"d":0,"h":0} a piece of the set: w its size east–west, d north–south, h its height. Or "kind" instead of w, d and h, when one fits: {presets}; then "faces" (a point or a name) says where its front looks.
{"do":"row","name":"","from":[x,y],"to":[x,y],"d":0,"h":0,"faces":"…"} a long piece; from and to are the ends of its centre line, d its depth; "faces", when it has a front, is a point or name its front looks toward.
{"do":"opening","name":"","at":[x,y],"toward":"…","width":0,"h":0} a way through: "toward" is a point or name the way through runs to, "width" the gap.
{"do":"prop","name":"","at":[x,y],"w":0,"d":0,"h":0,"faces":"…"} a big thing, sized like a block or with a "kind"; with "with":"<person>" instead of "at", it goes with that person.
{"do":"person","name":"","at":[x,y],"faces":"…"} a person.

## step: place-user

THE SHOT, word for word:
{text}

THE PLACE: {place}

THE CAST (names exactly as here):
{cast}

THE LAYOUT SO FAR:
{layout}
{note}

## step: moves

You are the film's layout artist. The shot is placed on a top-down plan; now you block it. Cut the shot's text into beats, in order, and walk every move each beat has.

- Beats already on the layout stay as they are: give them back unchanged. Everyone who already walks keeps their walks: walk only those who have none yet.
- A beat is a piece of the shot's text, word for word: every word, in order, nothing added, nothing dropped. Joined, the beats are the text exactly. Cut where what happens changes.
- Give each beat its seconds; together they make the shot's length.
- A walk is someone going from one place to another. In each beat, everyone who goes somewhere walks to one or more points, in order, each with a short action in plain words starting with a verb. Someone who stays where they are, whatever they do there, does not walk in it. A walk must be possible in the beat's seconds at that person's pace.
- Nobody walks into or through a piece of the set: go around it, with a point at each turn.
- A thing that goes with someone moves wherever they do.
- The plan is in metres: x east, y north. A point is [x, y], or the name of something placed.

Return ONLY a JSON object, no prose and no code fences:
{"beats":[{"text":"","seconds":0}],"steps":[{"do":"walk","beat":1,"name":"","to":[x,y],"action":""}]}
"beat" is the beat's number, from 1. Names exactly as on the layout.

## step: moves-user

THE SHOT, word for word:
{text}

ITS LENGTH: {seconds} s

THE LAYOUT SO FAR:
{layout}
{note}

## step: cameras

You are the film's director of photography. The shot is placed and blocked on a top-down plan, beat by beat. Now cover it with the fewest cameras that tell it. Cameras already on the layout stay as they are: give only the cameras for beats no camera covers yet, in cut order. A camera on the layout that covers no beat yet may be given its beats: name it and give only "beats". Each camera covers one beat or a run of beats one after another; together they cover every beat once, in order. Cut only when the person to watch changes, or when the same person needs a new size or side; a beat where nobody new acts stays on the camera before it.

Say each camera as a crew says it, never as a place on the plan: code puts it where that framing needs it.
- "watches": the one person it watches, by their name on the layout.
- "size": how big they are in frame: {sizes}.
- "side": which side of them the camera is, as they face or as they travel: {sides}.
- "lens" in mm (full frame) and "height" in metres (most cameras 1.2 to 1.7; low near the ground, high above heads).
- "move": {moves}. A pan turns to follow them, a track travels beside them, a push closes in by "push" metres.
- "name": a short name for the camera.
Keep the people on the same side of each other across cuts, unless a beat moves them.

Return ONLY a JSON object, no prose and no code fences:
{"cameras":[{"name":"","beats":[1],"watches":"","size":"","side":"","lens":35,"height":1.5,"move":"static"}]}

## step: cameras-user

THE SHOT, word for word:
{text}

THE LAYOUT SO FAR, beats included:
{layout}
{note}

## step: fix

Code checked your answer against the layout. Correct these and return the whole answer again, the same JSON:
{problems}

## step: cast-person

- {name} (a person): {description}

## step: cast-prop

- {name} (a thing): {description}

## step: layout-empty

(nothing placed yet)

## step: layout-person

{name}: a person at [{x}, {y}], facing {facing}°

## step: layout-move

  beat {beat}: to [{x}, {y}], {action}

## step: layout-set

{name}: set, centre [{x}, {y}], {w} × {d} m, {h} m high, facing {facing}°

## step: layout-prop

{name}: a thing at [{x}, {y}], {w} × {d} m, {h} m high, facing {facing}°

## step: layout-with

(goes with {name})

## step: layout-camera

{name}: camera for beats {beats} at [{x}, {y}], facing {facing}°, {lens} mm, {height} m high, {move}

## step: beat-line

Beat {n} ({seconds} s): {text}

## step: note-place

THE DIRECTOR'S NOTE: {note}
Do what the note asks, and change nothing else. To change something on the layout, give its step again under its name, the whole step as it should be now; to take something off, give {"do":"remove","name":""}. Everything the note does not name stays as it is.

## step: note-moves

THE DIRECTOR'S NOTE: {note}
Do what the note asks, and change nothing else. You may cut the beats anew if the note asks for it; then walk again everyone who walks. To change someone's walks, give all their walks as they should be now. Everyone the note does not name keeps their walks.

## step: note-cameras

THE DIRECTOR'S NOTE: {note}
Do what the note asks, and change nothing else. To change a camera on the layout, give it again under its name, whole, as it should be now; to take cameras off, add "remove":["name"] to the answer. Every camera the note does not name stays as it is, and together the cameras still cover every beat once, in order.

## step: none

(none)

## step: not-stated

(not stated)

## step: not-json

the answer was not the JSON asked for

## step: build-not-a-point

The {step} step for {about}: {field} must be a point [x, y] or the name of something placed.

## step: build-needs-size

The {step} step for {about} needs w, d and h in metres above 0, or a kind, one of: {kinds}.

## step: build-needs-fields

The {step} step {about} is missing something it needs: give every field the step shows, with sizes above 0.

## step: build-same-point

The row step for {about} runs from a point to the same point.

## step: build-too-small

{name} is small enough to be held in the hand, so it is left off the plan.

## step: build-bad-with

The prop {name} goes "with" {with}, who is not a person placed: "with" is the name of the person who rides or pushes it.

## step: build-inside

{name} stands inside the {piece}: place them beside it.

## step: build-needs-note

Nothing on the layout is taken off unless the director's note asks for it: leave {about} as it is.

## step: build-not-on-layout

{name} is not on the layout; use the names as the layout has them.

## step: build-beats-kept

The beats on the layout stay as they are: give them back unchanged.

## step: build-walk-again

The beats are cut anew, so everyone who walks walks again: give {name}'s walks in the new beats.

## step: build-camera-no-beats

The camera {about} covers no beat: give it its beats.

## step: build-unknown-step

A step does "{step}", which is not one of the steps given.

## step: build-no-beats

The answer has no beats.

## step: build-beats-not-text

The beats, joined, are not the shot's text word for word: every word of it, in order, nothing added or changed.

## step: build-beat-seconds

Every beat needs its seconds, above 0.

## step: build-beats-add-up

The beats add up to {sum} s; the shot is {seconds} s.

## step: build-not-placed

{name} is not a person on the layout; use the names as the layout has them.

## step: build-not-a-beat

A walk of {name} names a beat there is not.

## step: build-walks-through

In beat {beat}, {name} walks into or through the {piece}: go around it, with a point at each turn.

## step: build-beats-once

The cameras must cover every beat once, in order: {beats}.

## step: build-bad-camera

The camera {about} needs a name, its beats, a size ({sizes}), a side ({sides}), a lens of 8–800 mm, a height above 0 and a move ({moves}), with push in metres when it pushes in.

## step: build-camera-inside

The camera {about} would stand inside the {piece}: watch from another side, or closer.

## step: build-out-of-frame

The camera {about} loses {name} {at} s into its {seconds} s: pan or track with them, or go wider.

## step: build-hidden-behind

The camera {about} sees {name} only through the {piece}: watch from another side.

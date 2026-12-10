---
name: filmjam-layout
description: Stages a shot on FilmJam in passes, each adding one layer to the layout as it stands — place (the pieces, the movers and the things where they start), moves (the shot's text in beats, and every move per beat), cameras (one for each run of beats, said as what it watches and how). Code builds every layer in metres and checks its form.
---

# FilmJam layout

Stages a shot on FilmJam in passes, the order a crew works in. Each pass reads the shot's text word for word and the layout as it stands (with anything the director changed by hand). The layout is the director's: a pass keeps everything on it and adds what its layer lacks. With the director's note it may also change or take off what the note names. A pass runs as often as the director asks, in any order. The answer is steps in metres on the plan; code works out every angle, turn and camera position, and checks only the form of the answer, never what the things in it are. Nothing here assumes a kind of shot: what things are, how they move and what they block comes from the shot's text.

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
| cast-person, cast-prop | one of the film's cast or props, in {cast} | {name} {description} |
| layout-empty | the layout before anything is placed | — |
| layout-person, layout-set, layout-prop | one placed mover, piece or thing, in {layout} | {name} {x} {y} {facing} {w} {d} {h} |
| layout-move | one move of the mover above it | {beat} {x} {y} {action} |
| layout-with | after a thing that goes with a mover | {name} |
| layout-camera | one camera | {name} {x} {y} {facing} {beats} {lens} {height} {move} |
| beat-line | one beat of the shot | {n} {seconds} {text} |
| note-place, note-moves, note-cameras | the director's note to that pass, when there is one, and what it may change | {note} |
| none | stands for an empty cast | — |
| not-stated | stands for something left out | — |
| not-json | the problem named when the answer is not the JSON | — |
| build-* | a problem code found in the answer or in the built layout | {step} {about} {field} {name} {beat} {at} {seconds} {sum} {beats} {sizes} {sides} {moves} {kinds} {with} |

## step: place

You are the film's layout artist. You place one shot on a top-down plan, the way it stands when the shot begins. The plan is for blocking: where everything that acts or moves is, and what is around it. You move nothing and you place no camera: those come later.

The plan is a top-down view in metres: x runs east (right on the plan), y runs north (up the plan). You say where things are as points [x, y] and what they face, as a point or the name of something placed; code works out every angle, so you never give one.

Place what the shot's blocking needs, as the text has it:
- every mover: whoever or whatever in the text acts, moves on its own, speaks or is watched;
- the pieces of the place that matter to where movers are, how they move or what is seen, at their size in this shot;
- the things that matter to the blocking or that the shot is about.
Leave out what changes none of that. A mover or thing of the cast goes by its name exactly as the cast gives it; anything else gets a short plain name of its own.

- A thing that moves along with a mover goes "with" it: it starts where the mover stands and goes wherever it goes.
- Everything already on the layout stays exactly as it is; place only what is missing, around it.

Return ONLY a JSON object {"steps":[...]}, no prose and no code fences. Each step is one of:
{"do":"block","name":"","at":[x,y],"w":0,"d":0,"h":0,"faces":"…"} a piece of the place: w its size east–west, d north–south, h its height. Or "kind" instead of w, d and h, when one fits: {presets}; then "faces" (a point or a name) says where its front looks.
{"do":"row","name":"","from":[x,y],"to":[x,y],"d":0,"h":0,"faces":"…"} a long piece; from and to are the ends of its centre line, d its depth; "faces", when it has a front, is a point or name its front looks toward.
{"do":"prop","name":"","at":[x,y],"w":0,"d":0,"h":0,"faces":"…"} a thing, sized like a block or with a "kind"; with "with":"<mover>" instead of "at", it goes with that mover.
{"do":"mover","name":"","at":[x,y],"faces":"…"} a mover.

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

You are the film's layout artist. The shot is placed on a top-down plan; now you block it. Cut the shot's text into beats, in order, and give every move each beat has.

- Beats already on the layout stay as they are: give them back unchanged. Every mover that already has moves keeps them: give moves only to movers that have none yet.
- A beat is a piece of the shot's text, word for word: every word, in order, nothing added, nothing dropped. Joined, the beats are the text exactly. Cut where what happens changes; a shot where nothing changes is one beat.
- Give each beat its seconds; together they make the shot's length.
- A move is a mover going from one place to another, the way the text has it go. In each beat, every mover that goes somewhere goes to one or more points, in order, each with a few plain words of what it does on the way. A mover that stays where it is, whatever it does there, has no move in it. Many shots have no moves: then "steps" is []. Each move fits its beat's seconds at the speed that mover has in the shot.
- A thing that goes with a mover goes wherever the mover goes.
- The plan is in metres: x east, y north. A point is [x, y], or the name of something placed.

Return ONLY a JSON object, no prose and no code fences:
{"beats":[{"text":"","seconds":0}],"steps":[{"do":"move","beat":1,"name":"","to":[x,y],"action":""}]}
"beat" is the beat's number, from 1. Names exactly as on the layout.

## step: moves-user

THE SHOT, word for word:
{text}

ITS LENGTH: {seconds} s

THE LAYOUT SO FAR:
{layout}
{note}

## step: cameras

You are the film's director of photography. The shot is placed and blocked on a top-down plan, beat by beat. Now cover it with the cameras that tell it, the way the text has it seen. Cameras already on the layout stay as they are: give only the cameras for beats no camera covers yet, in cut order. A camera on the layout that covers no beat yet may be given its beats: name it and give only "beats". Each camera covers one beat or a run of beats one after another; together they cover every beat once, in order.

Say each camera as a crew says it, never as a place on the plan: code puts it where that framing needs it.
- "watches": the one thing placed it frames, by its name on the layout: a mover, a thing or a piece of the place.
- "size": how much of the frame's height it fills: {sizes}.
- "side": which side of it the camera is, as it faces or as it travels: {sides}.
- "lens" in mm (full frame) and "height" in metres above the ground of the plan.
- "move": {moves}. A pan turns to follow it, a track travels beside it, a push closes in by "push" metres.
- "name": a short name for the camera.

Return ONLY a JSON object, no prose and no code fences:
{"cameras":[{"name":"","beats":[1],"watches":"","size":"","side":"","lens":35,"height":1.5,"move":"static"}]}

## step: cameras-user

THE SHOT, word for word:
{text}

THE LAYOUT SO FAR, beats included:
{layout}
{note}

## step: fix

Code checked the form of your answer against the layout. Correct these and return the whole answer again, the same JSON:
{problems}

## step: cast-person

- {name} (cast): {description}

## step: cast-prop

- {name} (a thing): {description}

## step: layout-empty

(nothing placed yet)

## step: layout-person

{name}: a mover at [{x}, {y}], facing {facing}°

## step: layout-move

  beat {beat}: to [{x}, {y}], {action}

## step: layout-set

{name}: piece, centre [{x}, {y}], {w} × {d} m, {h} m high, facing {facing}°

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
Do what the note asks, and change nothing else. You may cut the beats anew if the note asks for it; then give again the moves of every mover that moves. To change a mover's moves, give all its moves as they should be now. Every mover the note does not name keeps its moves.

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

The {step} step for {about} is missing a field it needs: give every field the step shows, with every size above 0.

## step: build-same-point

The row step for {about} runs from a point to the same point.

## step: build-bad-with

The prop {name} goes "with" {with}, which is not a mover placed: "with" is the name of the mover it goes with.

## step: build-needs-note

Nothing on the layout is taken off unless the director's note asks for it: leave {about} as it is.

## step: build-not-on-layout

{name} is not on the layout; use the names as the layout has them.

## step: build-beats-kept

The beats on the layout stay as they are: give them back unchanged.

## step: build-walk-again

The beats are cut anew, so every mover that moves moves again: give {name}'s moves in the new beats.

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

{name} is not on the layout; use the names as the layout has them.

## step: build-not-a-beat

A move of {name} names a beat there is not.

## step: build-beats-once

The cameras must cover every beat once, in order: {beats}.

## step: build-bad-camera

The camera {about} needs a name, its beats, a size ({sizes}), a side ({sides}), a lens of 8–800 mm, a height above 0 and a move ({moves}), with push in metres when it pushes in.

## step: build-out-of-frame

The camera {about} loses {name} from its frame {at} s into its {seconds} s.

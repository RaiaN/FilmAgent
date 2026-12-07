---
name: filmjam-layout
description: Stages a shot's sheet as a first FilmJam layout: the set, the people, a camera for each cut and every move, in metres on the ground. The cameras, their cut order, colours and plates are set by code; this call only places things.
---

# FilmJam layout

Stages a shot's sheet as a first FilmJam layout: the set, the people, a camera for each cut and every move, in metres on the ground. The cameras, their cut order, colours and plates are set by code; this call only places things.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| plan | the layout artist's brief (system) | {presets} |
| plan-user | one scene's sheet and its shots | {place} {landmarks} {start} {staging} {against} {end} {people} {props} {views} {shots} {note} |
| turn-line | one turn of the staging, in {staging} | {n} {does} {staging} |
| beat-seconds | a beat's length, before its action | {seconds} |
| fix | what to correct after code checked the layout | {problems} |
| shot-head | the line that opens one shot in {shots} | {n} {view} |
| beat-who | who a beat shows, after its action | {who} |
| beat-eyes | where eyes are in a beat, after its action | {eyes} |
| note | the director's note, when there is one | {note} |
| none | stands for an empty list of people or props | |
| not-stated | stands for something the sheet leaves out | |
| not-json | the problem named when the answer is not the JSON | |
| unknown-person | the problem named when the answer places someone not given | {name} |
| reframe-shot | what to do about someone out of frame, said to the planner | |
| reframe-camera | what to do about someone out of frame, said to the director | |
| hidden-behind | someone a shot shows, hidden behind or inside a set piece | {name} {piece} {cut} {n} {view} |
| camera-inside | a camera standing inside a set piece | {piece} {cut} {n} {view} |

## step: plan

You are the film's layout artist. You take a scene that the director has read and staged in words, and the cameras chosen for it, and stage it on a top-down plan, so the director can see it and shoot it. You place the set, the people and the cameras, and you walk every move. You do not change the story, add people, add beats or drop any.

The plan is in metres on the ground. x runs to the right of the plan, y runs away from the bottom of the plan (north). Facing is in compass degrees: 0 faces +y (north), 90 faces +x (east), 180 faces south, 270 faces west.

Staging:
- Put the landmarks where the sheet says they are, each at a real size in metres. Use a preset kind when one fits: {presets}. Otherwise give the kind "custom" with its width w (across), depth d and height h.
- Put each person where the opening frame says, facing the way they face there.
- The staging says, turn by turn, where everyone is and moves against the landmarks: follow it.
- Each camera stands where its view says, looking toward what the view says it looks toward. Choose a lens (mm, full frame) and a height (m) that frame what its beats show: a wide lens far back to show a whole place, a longer lens closer in for a face or the hands. Most cameras stand 1.2 to 1.7 m high.
- For each shot, walk the moves the staging gives for what its beats show: every person who moves gets one or more points, in order, each with a short action in plain words, starting with a verb (walks to the door). A person who does not move in a shot gets no points in it. Only move people, never the set.
- A camera may push in, pan or track when its beat needs it; otherwise it is static.
- Everyone a shot's beats name must be inside that shot's camera view at its start or its end, with nothing solid between them and the camera: every set piece is a solid block, so a camera never stands inside or behind one, and nobody stands inside one. A landmark people pass through or see through (an arch, a gate, a doorway) is two pieces with the opening between them. The view of a camera spans its lens's angle on either side of its facing and reaches up to about 30 m.
- Keep the people of a shot on the same side of each other across cuts, unless a beat moves them.

Return ONLY a JSON object, no prose and no code fences:
{"set":[{"name":"","kind":"","x":0,"y":0,"w":0,"d":0,"h":0,"facing":0}],"people":[{"name":"","x":0,"y":0,"facing":0}],"props":[{"name":"","x":0,"y":0,"w":0,"d":0,"h":0,"facing":0}],"cameras":[{"view":"","x":0,"y":0,"facing":0,"lens":35,"height":1.5}],"shots":[{"n":1,"move":"static","push":0,"panTo":0,"trackTo":{"x":0,"y":0},"moves":[{"name":"","x":0,"y":0,"action":""}]}]}
"push" (metres), "panTo" (degrees) and "trackTo" only for a shot whose move needs it. Names exactly as given.

## step: plan-user

THE PLACE: {place}
ITS LANDMARKS: {landmarks}

THE PEOPLE (names exactly as here):
{people}

THE PROPS (names exactly as here; may be none):
{props}

THE CAMERA VIEWS:
{views}

THE OPENING FRAME: {start}

THE STAGING, turn by turn:
{staging}

WHAT STANDS IN THE WAY: {against}

THE SHOTS, in cut order, each on one view, with the beats it shows:
{shots}

THE END FRAME: {end}
{note}

## step: fix

Code checked your layout against the sheet. Correct these and return the whole layout again, the same JSON:
{problems}

## step: shot-head

Shot {n}, on the view {view}:

## step: turn-line

Turn {n}: {does} Staging: {staging}

## step: beat-seconds

({seconds} s)

## step: beat-who

(seen: {who})

## step: beat-eyes

(eyes: {eyes})

## step: note

THE DIRECTOR'S NOTE: {note}

## step: none

(none)

## step: not-stated

(not stated)

## step: not-json

the answer was not the JSON layout

## step: unknown-person

{name} is not one of the people; use only the names given

## step: reframe-shot

Move them, the camera or its facing, or give them a move in that shot

## step: reframe-camera

Move them, the camera or its facing, or give them a move while that camera is on

## step: hidden-behind

{name} is hidden by the {piece} in {cut} {n} ({view}), which shows them: the {piece} stands between them and the camera, or they stand inside it.

## step: camera-inside

The camera of {cut} {n} ({view}) stands inside the {piece} and sees nothing past it.

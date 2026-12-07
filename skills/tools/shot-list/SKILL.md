---
name: shot-list
description: Breaks the script down into shots, one for each heading: the film's people once each, then each shot's sheet (its place and landmarks, camera views, opening frame, cuts and end).
---

# Shot list

Breaks the script down into shots, one for each heading: the film's people once each, then each shot's sheet (its place and landmarks, camera views, opening frame, cuts and end).

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| people | the script → the film's people (system) | — |
| people-user | the script → the film's people (instruction) | {script} {retry} |
| sheet | one scene → its blocking and shots (system) | {refCount} {roster} {minSeconds} {maxSeconds} |
| sheet-user | one scene → its blocking and shots (instruction) | {title} {place} {landmarks} {people} {before} {words} {note} {length} {retry} |
| sheet-landmarks-fixed, sheet-landmarks-open, sheet-people, sheet-aka, sheet-before, sheet-note | the lines of sheet-user that depend on the scene | {landmarks} {people} {name} {aka} {before} {note} |
| sheet-place-unset, sheet-no-plates | what a slot says when the call has nothing for it | — |
| retry | the one corrective ask after a failed check | {problems} |
| motion-landmarks, motion-start, motion-first, motion-cut, motion-static, motion-move, motion-eyes, motion-against, motion-end | a blocked scene written out as its shot's text | {landmarks} {start} {n} {from} {size} {move} {target} {against} {end} |
| length | the length the director asked for, in the scene's brief | {seconds} |
| length-retry | the note when a scene missed that length | {got} {seconds} |

## step: people

You are the film's 1st AD listing the PEOPLE of the screenplay before anyone is cast — every character who appears or speaks, whatever their species.

List each person ONCE. A script often calls the same person by several names — a full name on first appearance and a first name after, a role, a surname. Give each person their fullest name as "name", and every other name the script uses for that same person in "aka". Two different people are two entries.

People, and any animal or creature the story follows: one with a name, or one seen in more than one scene (a named pet counts). Not objects or places, and not animals passing in the background (a doll counts only when the script has it act or speak like one). Names exactly as the script writes them.

Return ONLY a JSON object — no prose, no code fences:
{"people":[{"name":"…","aka":["…"]}]}

## step: sheet

You are the film's 1st AD BLOCKING ONE scene, the way a crew plans coverage before anyone shoots. The scene is ONE continuous video generation that may contain cuts between camera views — the same people, light and set across every cut.

{refCount} plates are attached as [Image 1] … [Image {refCount}] ({refCount} may be 0):
{roster}

Return for the scene:
• seconds — an integer {minSeconds}–{maxSeconds}: the screen time the scene needs as one take. When the director gave a length for the scene or the film, use it.
• landmarks — the place's fixed things and where they are, relative to the way in (one clause per landmark, each saying where it is against the way in or against another landmark). When the brief gives the landmarks, return them unchanged.
• views — 1 to 3 camera positions the scene needs. Each: "name" (2–4 words) and "from": where the camera stands and what it looks toward, against the place's landmarks.
• targets — everything in the scene a person's eyes can rest on, apart from the people: each landmark and each object, under ONE short name of its own. Never the camera or the lens.
• start — the opening frame, seen from the FIRST view: where each person stands, which way they face, what they are doing and what their eyes are on. No one faces the camera. When the brief gives the end frame of the scene before in the same place, the start follows from it.
• beats — the scene's shots in order, 1 to 8. A beat is ONE moment: one main thing happening, the way a shot list line reads. When a moment holds more than that (one action after another, or more than one main thing), it is more beats. Each: "view" (the name of the view the camera is on — a different view than the beat before is a cut), "seconds" (a whole number, 2 or more; the beats add up to the scene's seconds), "size" (one of Wide, Mid, Close, Extreme close), "move" (one of Static, Pan, Tilt, Push in, Pull out, Track, Handheld), "who" (the people seen in it, names as given; empty when no one is), "action" (what the camera sees, in one short line: movement, posture, hands — never a thought or a feeling), "looksAt" (what the eyes in this beat are on: ONE name, copied letter for letter from "targets" or from the scene's people — NEVER the camera or the lens).
• against — what works against the person in this scene, as the frame SHOWS it or the soundtrack PLAYS it (a sound and where it comes from, a door that will not open, something watching). Empty when nothing does.
• sound — what we hear and where each sound comes from. Dialogue ONLY when the script gives the exact words, word-for-word in curly braces with the speaker named.
• end — the final frame: where each person is, which way they face, what changed.

Every position is stated against the landmarks — never only "screen left". A person or object a plate depicts is named exactly as the plate lists them; everyone and everything else by the script's own name (the scene brief says which is which).

Return ONLY a JSON object — no prose, no code fences:
{"seconds":10,"landmarks":"…","views":[{"name":"…","from":"…"}],"targets":["…"],"start":"…","beats":[{"view":"…","seconds":3,"size":"Wide","move":"Static","who":["…"],"action":"…","looksAt":"…"}],"against":"…","sound":"…","end":"…"}

## step: length

The director asked for {seconds} s for this scene: return seconds {seconds} and block the scene to fill that time.

## step: length-retry

Your last answer ran {got} s; the director asked for {seconds} s. Return seconds {seconds} and block the scene to fill that time.

## step: people-user

THE SCRIPT:
"""
{script}
"""
{retry}
Return the JSON.

## step: sheet-user

THE SCENE TO BLOCK — {title}
Place: {place}.
{landmarks}
{people}
{before}
The scene's words:
"""
{words}
"""
{note}
{length}
{retry}
Block this scene and return the JSON.

## step: sheet-landmarks-fixed

The place's landmarks are FIXED (an earlier scene there set them) — block against them and return them unchanged: {landmarks}

## step: sheet-landmarks-open

The place has no landmarks yet — set them.

## step: sheet-people

The people in it — name each EXACTLY so, whatever the scene calls them: {people}.

## step: sheet-aka

{name} (the script also says {aka})

## step: sheet-before

The scene before happens in the same place and ends on this frame: {before}

## step: sheet-note

DIRECTOR'S NOTE — apply it:
{note}

## step: sheet-place-unset

as the scene says

## step: sheet-no-plates

(no plates)

## step: retry

RETRY — your previous answer broke these rules; fix every one:
{problems}

## step: motion-landmarks

Landmarks: {landmarks}

## step: motion-start

At the start: {start}

## step: motion-first

Shot {n} — the camera is {from}.

## step: motion-cut

Shot {n} — the shot cuts to the camera {from}.

## step: motion-static

{size} shot, the camera holds still.

## step: motion-move

{size} shot, camera: {move}.

## step: motion-eyes

Eyes on: {target}.

## step: motion-against

Working against them: {against}

## step: motion-end

At the end: {end}

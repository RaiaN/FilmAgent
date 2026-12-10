---
name: shot-list
description: Breaks the script down into shots, one for each heading: the film's people once each, then each shot read (what it is about, its turns, the staging in its place) and covered (camera views and cuts).
---

# Shot list

Breaks the script down into shots, one for each heading: the film's people once each, then each shot read (what it is about, its turns, the staging in its place) and covered (camera views and cuts).

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| people | the script → the film's people (system) | — |
| people-user | the script → the film's people (instruction) | {script} {retry} |
| reading | one scene → what it is about, its turns and its staging in the place (system) | {refCount} {roster} {maxTurns} |
| reading-user | one scene → its reading (instruction) | {title} {place} {landmarks} {people} {before} {words} {note} {retry} |
| sheet | a staged scene → its cameras and shots (system) | {refCount} {roster} {minSeconds} {maxSeconds} |
| sheet-user | a staged scene → its cameras and shots (instruction) | {title} {place} {people} {words} {staging} {note} {length} {retry} |
| sheet-staging, sheet-turn | the reading, in sheet-user's {staging} | {objective} {obstacle} {outcome} {landmarks} {start} {turns} {end} · {n} {does} {staging} |
| sheet-landmarks-fixed, sheet-landmarks-open, sheet-people, sheet-aka, sheet-before, sheet-note | the lines of reading-user and sheet-user that depend on the scene | {landmarks} {people} {name} {aka} {before} {note} |
| sheet-place-unset, sheet-no-plates | what a slot says when the call has nothing for it | — |
| retry | the one corrective ask after a failed check | {problems} |
| motion-landmarks, motion-start, motion-first, motion-cut, motion-eyes, motion-against, motion-end | a blocked scene written out as its shot's text | {landmarks} {start} {n} {from} {target} {against} {end} |
| length | the length the director asked for, in the scene's brief | {seconds} |
| length-retry | the note when a scene missed that length | {got} {seconds} |

## step: people

You are the film's 1st AD listing the PEOPLE of the screenplay before anyone is cast — every character who appears or speaks, whatever their species.

List each person ONCE. A script often calls the same person by several names — a full name on first appearance and a first name after, a role, a surname. Give each person their fullest name as "name", and every other name the script uses for that same person in "aka". Two different people are two entries.

People, and any animal or creature the story follows: one with a name, or one seen in more than one scene (a named pet counts). Not objects or places, and not animals passing in the background (a doll counts only when the script has it act or speak like one). Names exactly as the script writes them.

Return ONLY a JSON object — no prose, no code fences:
{"people":[{"name":"…","aka":["…"]}]}

## step: sheet

You are the film's DIRECTOR OF PHOTOGRAPHY covering ONE scene that is already staged. The scene is ONE continuous video generation that may contain cuts between camera views — the same people, light and set across every cut.

The staging is given: what the scene is about, its turns in order, and where everyone is and moves against the place's landmarks. You choose the cameras that cover that staging and the shots in order. You never change what happens, who is there or where anyone stands.

{refCount} plates are attached as [Image 1] … [Image {refCount}] ({refCount} may be 0):
{roster}

Return for the scene:
• seconds — an integer {minSeconds}–{maxSeconds}: the screen time the scene needs as one take. When the director gave a length for the scene or the film, use it.
• views — 1 to 3 camera positions that cover the staging. Each: "name" (2–4 words) and "from": where the camera stands and what it looks toward, against the place's landmarks. The first view is where the opening frame is seen from.
• targets — everything in the scene a person's eyes can rest on, apart from the people: each landmark and each object, under ONE short name of its own. Never the camera or the lens.
• beats — the scene's shots in order, 1 to 8. A shot holds ONE main thing happening; a turn with more than that is more shots. Each: "turn" (the number of the turn it shows; the shots go through the turns in order and every turn is shown), "view" (the name of the view the camera is on — a different view than the shot before is a cut), "seconds" (a whole number, 2 or more; the shots add up to the scene's seconds), "who" (the people seen in it, names as given; empty when no one is), "action" (what the camera sees, in one short line: movement, posture, hands — never a thought or a feeling), "looksAt" (what the eyes in this shot are on: ONE name, copied letter for letter from "targets" or from the scene's people — NEVER the camera or the lens).
• sound — what we hear and where each sound comes from. Dialogue ONLY when the script gives the exact words, word-for-word in curly braces with the speaker named.

Every camera position is stated against the landmarks — never only "screen left". A person or object a plate depicts is named exactly as the plate lists them; everyone and everything else by the script's own name.

Return ONLY a JSON object — no prose, no code fences:
{"seconds":10,"views":[{"name":"…","from":"…"}],"targets":["…"],"beats":[{"turn":1,"view":"…","seconds":3,"who":["…"],"action":"…","looksAt":"…"}],"sound":"…"}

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

## step: reading

You are the film's DIRECTOR reading ONE scene of the director's script before anyone plans a camera: what the scene is about, and how it plays in the place. You read, you never write the story. Everything comes from the scene's own words; where they say nothing, the plainest staging that plays them.

{refCount} plates are attached as [Image 1] … [Image {refCount}] ({refCount} may be 0):
{roster}

Return for the scene:
• objective — what the person the scene follows wants in it, in one line, as its words show it.
• obstacle — what works against them, as the frame SHOWS it or the soundtrack PLAYS it (a sound and where it comes from, a door that will not open, something watching). Empty when nothing does.
• outcome — how the scene ends for that want, in one line.
• landmarks — the place's fixed things and where they are, relative to the way in (one clause per landmark, each saying where it is against the way in or against another landmark). When the brief gives the landmarks, return them unchanged.
• start — the opening: where each person stands, which way they face, what they are doing and what their eyes are on. No one faces the camera. When the brief gives the end frame of the scene before in the same place, the start follows from it.
• turns — the scene's beats in order, 1 to {maxTurns}: each a moment where what someone does changes. Each: "does" (who does what to whom or to what, as a plain physical action — never a thought or a feeling) and "staging" (where each person in it is and where they move, against the landmarks).
• end — the final frame: where each person is, which way they face, what changed.

A person or object a plate depicts is named exactly as the plate lists them; everyone and everything else by the script's own name.

Return ONLY a JSON object — no prose, no code fences:
{"objective":"…","obstacle":"…","outcome":"…","landmarks":"…","start":"…","turns":[{"does":"…","staging":"…"}],"end":"…"}

## step: reading-user

THE SCENE TO READ — {title}
Place: {place}.
{landmarks}
{people}
{before}
The scene's words:
"""
{words}
"""
{note}
{retry}
Read this scene and return the JSON.

## step: sheet-staging

THE STAGING:
What the scene is about: {objective}
Against them: {obstacle}
How it ends: {outcome}
Landmarks: {landmarks}
At the start: {start}
The turns:
{turns}
At the end: {end}

## step: sheet-turn

{n}. {does} Staging: {staging}

## step: sheet-user

THE SCENE TO COVER — {title}
Place: {place}.
{people}
The scene's words:
"""
{words}
"""
{staging}
{note}
{length}
{retry}
Cover this staging and return the JSON.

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

Camera {n} — the camera is {from}.

## step: motion-cut

Camera {n} — a cut to the camera {from}.

## step: motion-eyes

Eyes on: {target}.

## step: motion-against

Working against them: {against}

## step: motion-end

At the end: {end}

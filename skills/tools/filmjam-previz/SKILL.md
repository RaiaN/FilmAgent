---
name: filmjam-previz
description: Turns a FilmJam layout's computed facts into the brief its previz take is written from, and writes the look pass that turns the previz's plain shapes into their plates.
---

# FilmJam previz

Turns a FilmJam layout's computed facts into the brief its previz take is written from, and writes the look pass that turns the previz's plain shapes into their plates.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| brief | a layout's shot facts → the brief for the video prompt | {reference} {facts} |
| with-blockout | {reference} when the blockout video goes with the prompt | — |
| without-blockout | {reference} when it does not | — |
| blockout-role | the opening of the prompt when the blockout video goes with it | — |
| look | the previz look, pinned on the prompt | — |
| look-pass | the brief for the look pass: an edit of a previz take that turns each plain shape into its plate | {source} {plated} {named} {place} |
| plated-line | one line of {plated}: a shape and the picture it becomes | {shape} {name} {plate} |
| named-line | one line of {named}: a shape with no picture, by its name | {shape} {name} |
| place-line | {place}, when the layout has a title | {title} |
| facts-authority | what the brief is to the video prompt writer: computed facts that rule | — |
| left-out · left-out-all | the one corrective ask after a prompt leaves something out | {gaps} · — |
| lens-ultra-wide · lens-wide · lens-moderately-wide · lens-normal · lens-short-telephoto · lens-telephoto · lens-long-telephoto | what a lens looks like, picked by its focal length (up to 20, 30, 45, 65, 110, 180 mm, and longer) | — |

## step: look-pass

Replace every plain shape and the grey world in {source} with the real scene. Keep exactly as they are in {source}: every figure's path and timing, where each object stands, every camera position, framing, move and cut. Only how things look changes.

{plated}
{named}
{place}
The ground, the surroundings and the light become real and match the pictures. No text, lines or labels on screen.

## step: plated-line

Replace the {shape} with {name}, as in {plate}.

## step: named-line

The {shape} is {name}.

## step: place-line

The place: {title}.

## step: brief

A previz of one scene, shot by shot, from a top-down layout. The shot facts below are computed from the layout and they are the truth: keep every left, centre or right of frame, every distance and shot size, every move and its direction, and the shots in cut order. Add no people, objects, moves or story.

Write each shot in cut order. Begin each with its number and length in the form Shot 1 (8 s): and put the words Cut to between shots. Name every subject exactly as the facts do, each time it appears. The facts name a person as the <colour> figure and an object of a standard kind as the <colour> <kind>; any other thing goes by its own name, unchanged, with its colour in brackets after it: write that name letter for letter. Describe each lens by what it looks like, never by a number. No sound.

{reference}

THE SHOT FACTS:
{facts}

## step: with-blockout

A blockout video of this layout goes with the prompt and carries every path, timing, camera move and cut. Write what happens, as the facts say; do not mention the video or any image.

## step: without-blockout

Nothing goes with the prompt: the words alone must place everything.

## step: blockout-role

@Video1 is a coarse blockout of this scene. Use it for every figure's path and timing, where each object stands, and each shot's camera position, framing, move and cut. The plain coloured shapes in @Video1 are the figures and objects named below by the same colours. Please note that this is not video editing.

## step: look

a grey blockout: every person a plain solid figure in their colour with no face or clothing detail, every object a plain solid block in its colour, the world untextured grey under flat even light, no text, lines or labels on screen

## step: facts-authority

The text below is a brief whose shot facts are computed from a layout. Those facts are the authority on what is in frame, where everything stands, every move and the timing. Write them as the prompt, in the spec's form: change no fact, add none and leave none out. Keep each shot's heading and each subject's name exactly as the brief gives them. "dropped" stays empty.

## step: left-out

Your last prompt left out: {gaps}. Every one of them must appear.

## step: left-out-all

everything

## step: lens-ultra-wide

an ultra-wide lens: a very wide view takes in the whole space and plenty of ceiling or sky, lines rush toward the distance, near things look big and far things tiny, edges stretch slightly, everything sharp

## step: lens-wide

a wide lens: a wide view shows the surroundings around the subjects, depth feels exaggerated, the background looks small and far, nearly everything sharp

## step: lens-moderately-wide

a moderately wide lens: a natural, slightly wide view, the space reads clearly around the subjects, the background in normal proportion and only slightly soft

## step: lens-normal

a normal lens: perspective as the eye sees it, the background in natural proportion behind the subjects, a little soft

## step: lens-short-telephoto

a short telephoto lens: a tighter view, the subject separated from a softly blurred background, the background slightly enlarged and flattened toward the subject

## step: lens-telephoto

a telephoto lens: a narrow view, the background compressed and enlarged close behind the subject, strongly blurred, little of the surroundings visible

## step: lens-long-telephoto

a long telephoto lens: a very narrow view, the background flattened into a wall right behind the subject and heavily blurred, depth almost gone

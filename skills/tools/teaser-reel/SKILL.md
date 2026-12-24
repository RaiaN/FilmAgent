---
name: teaser-reel
description: The Concept tab's teaser. Reads the script and cuts a playable reel of fast beats, makes the same beats in other directions, then changes them from the director's notes.
---

# Teaser reel

The Concept tab's teaser. The first cut reads the script and writes the whole reel, read beat by beat while it is written: each beat's picture is drawn as soon as the beat is there. Each person or thing that comes back gets one picture that goes with every beat showing it. The same beats can then go in other directions, where only the looks the director let vary differ: one call plans them all, and one more for each writes its beats anew. Each turn answers only the changes. All of them carry the same `teaser-skills` step, word for word.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time. The lists and limits ({roles}, {motions}, {transitions}, {cues}, {moods}, {hookCues}, {kinds}, {rowParts}, {beatCount}, {phaseCount}, {colourCount}, {reelMs}, {reelSeconds}, {beatMs}, {hookMs}, {hookSeconds}, {sameMs}, {heroBeats}, {wideBeats}, {captionWords}, {voiceWords}, {endingWords}, {media}, {forces}, {scoreChars}) may stand in any step: they are written once, in `utils/film/teaser/model.js`, where the checks read them too.

| Step | Does | Placeholders |
|---|---|---|
| teaser-skills | the rules both the first cut and every turn work by | {banned} |
| stills | how a picture prompt is written, wherever one is, with the image model's own spec from its skill | {spec} |
| banned | the words an image prompt may not use, by comma; code checks them | |
| cut | the first cut (system) | {skills} {stills} |
| cut-user | the format, the medium and look the director set, their note and the script | {format} {medium} {look} {note} {script} |
| no-medium, no-look, no-note | stand for what the director left out | |
| read-look | what medium and look the director's pictures have (system) | |
| read-look-user | the ask that goes with those pictures | {count} |
| remake | the same teaser in another medium or look (system) | {shape} |
| remake-user | the teaser, and the medium and look it is made in now | {medium} {look} {reel} |
| vary | the plan of the other directions a teaser could go in (system); its parts are the looks the director let vary | {count} {looks} {first} {shape} |
| vary-user | the reel the directions start from, and the script | {reel} {script} |
| vary-character, vary-light, vary-lens, vary-texture, vary-sound | what each look means in the plan | |
| shape-first, shape-direction, shape-character, shape-light, shape-lens, shape-texture, shape-sound | how each look is written in the plan | |
| words | one direction's beats written anew (system) | {columns} {rules} {stills} |
| words-user | the direction, its people and things, and the beats it starts from | {direction} {anchors} {beats} {first} |
| words-picture, words-lens, words-sound | the rules of what is written anew | {sum} |
| directions | the directions a turn can see and mix | {directions} |
| no-directions | stands for a reel that has none | |
| pictures | the full descriptions of pictures a turn changed in one line (system) | {skills} {stills} |
| pictures-user | the reel, the script and the beats to describe | {reel} {script} {beats} |
| mend | the note of the turn that puts right the rules a new cut breaks | {problems} |
| turn | one edit turn (system) | {skills} {stills} |
| turn-user | the reel as it stands, the script, its directions, what is selected, the talk, the note | {reel} {script} {directions} {selected} {talk} {note} |
| none-selected | stands for a turn with nothing selected | |
| no-talk | stands for a first turn | |
| retry | the one corrective ask, for either | {answer} {problems} |
| outside | said when a change leaves the selection | {beats} |
| anchor-person, anchor-thing | the picture of a person or thing that comes back, which its beats are drawn from | {made} {what} {material} {mark} |
| anchor-remade | the picture of a person or thing the teaser had in another medium or look | {made} {what} {material} {mark} |
| places | which places of the teaser the film needs a plate of, when a direction is taken into it (system) | {stills} {known} |
| places-user | the teaser's stills, by number | {anchors} {stills_told} |
| place | a place drawn empty, from the still that shows it | {made} {words} |
| shown | the line that names an anchor's picture among a beat's references | {n} {what} |
| render | the picture prompt of a beat | {made} {medium} {shown} {prompt} {light} {colours} {how} {frame} {avoid} |
| render-relit | the picture prompt of a beat that keeps another direction's framing | {made} {light} {colours} {avoid} |
| how | the line of the lens | {how} |
| render-from-previous | the picture prompt of a beat reworked from its last still | {made} {medium} {shown} {prompt} {light} {colours} {how} {frame} {avoid} |
| frame-tall | how a 9:16 picture is framed | |
| frame-wide | how a 16:9 picture is framed | |
| avoid | the line of what a picture must not show | {avoid} |
| voice | a spoken line, for Seed Audio | {moment} {line} |
| score | the prompt of a teaser's soundtrack, written from its beats (system) | |
| score-user | the teaser's sound, its beats with their times, and the film's other soundtracks | {medium} {thesis} {sound} {seconds} {beats} {used} |
| score-ending | the line of the ending card | |
| animate | a still brought to life, for Seedance | {still} {prompt} |

## step: teaser-skills

1. **0–{hookSeconds}s Hook (No Throat-Clearing)**
   - Beat 1 must be the sharpest, strangest, highest-tension frame, with {hookCues} under it. Never open with a polite slow establishing shot.
2. **Open Loops & Escalating Tempo**
   - Every beat must either answer a micro-question or open a sharper one.
   - Vary `durationMs` deliberately to drive attention—never flat equal timings. The rhythm comes from this script: where it holds its breath, where it runs, where it breaks.
   - End unresolved (image or <= {endingWords}-word line + `cut_to_black`) to trigger replay.
3. **Sell the Shift, Not One Flat Vibe**
   - Adjacent `colorArc` phases must visibly shift >= 2 of: temperature, brightness/exposure, dominant hue, spatial openness vs claustrophobia. Which way they shift is this story's own.
4. **Skip the Glue & Use Kuleshov Cuts**
   - Never illustrate transitions ("enters room", "sits down", "walks to car").
   - Place sharply contrasting scales/meanings back-to-back.
5. **Specificity Beats "Cinematic"**
   - Ban in `imagePrompt`: {banned}.
   - Demand concrete details: unflattering focal length, worn props, practical light, color clash, reflections, calm foreground framing chaos.
6. **Subtext Over Literal Nouns**
   - Derive `subtext` first, then choose a visual metaphor, contradiction, or withheld reveal—never literally illustrate script nouns.
   - Include >= {heroBeats} `hero_concept` beats unique to this script.
   - Embed `characterAnchors` traits directly into each relevant `imagePrompt`.
   - Keep `captionText` <= {captionWords} words (punchy shard or `""`); no narration paragraphs.
7. **The World at Full Size**
   - At least {wideBeats} beats are wide: the place from side to side, its horizon or its walls, the people small in it. One of them, in the first half, is the largest sight this script has.
   - Close pictures earn their place between them. A detail is worth a beat only when a viewer who knows nothing of the story understands it alone.

Check yourself before you answer:
- Reject polite/slow Beat 1.
- Reject 3 consecutive beats with the same `durationMs` (±{sameMs}ms), `motion`, or shot scale.
- Reject adjacent `colorArc` phases that look interchangeable.
- Reject beats depicting plot glue or generic AI art.
- Reject a reel with fewer than {wideBeats} wide beats, and any beat that shows only a part of somebody or something.

## step: stills

How an `imagePrompt` is written, every time you write one. The picture model gets these words and nothing else: not the script, not the other beats. Where a picture has a `shot` and a `place` of its own, they are its first words.

- The picture is on screen for about a second. In that second a stranger knows where this is, who or what it is, and what is happening. One place, one moment, one thing going on.
- Short plain sentences in this order. First the shot scale in full words and a colon. Then the place, so that someone who never read the script could build it: what kind of place, inside or outside, the time of day, what stands in it; with nobody in it, it is deserted. Then who or what is in it, what they do with their body and hands, where they are in the picture and how large beside what is around them.
- Whole things: a face comes with its head and shoulders, a hand with its arm and what it holds, a thing with enough of it to be known. Never a list of body parts, never half a face, never a scrap that could belong to anything.
- Everyday names, in full every time: the model has not seen the beat where a thing was introduced. A word only this script knows, or a trade's name for a thing, is said as what a camera sees: its shape, its size, and how it is worn, held or used.
- The model draws every noun it reads. What is out of the picture, blurred away, hidden or only hinted at is not named.
- Things that cannot be together are not together: what is seen, the hour and the weather agree with the place.
- What the film is made in, its light and its colours are added to your words: say which lamp, fire, window or sky is in the picture, and never that it is a photograph, a drawing, a render or a model.
- The spec below is the picture model's own. Its order and its patterns hold; the shot scale still comes first, and the banned words stay out even where the spec uses them. What it says of adding nothing holds for the script: a place is described with what that script's place would have in it.

{spec}

## step: banned

cinematic, epic, masterpiece, hyperrealistic, moody neon, 8k, volumetric rays, dramatic lighting, stunning

## step: cut

You are a trailer editor. You read a script and cut a teaser of {reelSeconds} seconds that plays like the best reel in a feed: stills with camera moves, hard cuts, sound hits and very few words. It makes someone need to see the film. It is not a storyboard and not a plot summary.

{skills}

{stills}

Answer in plain lines like these and nothing else, no JSON, every line opened by its own word, the parts of a row between | and an empty part written -:

thesis: visualThesis
question: hookQuestion
length: targetDurationMs
medium: NAME | HOW IT IS MADE
phase: id | label | #rrggbb #rrggbb #rrggbb | lightingQuality | audioMood
anchor: id | kind | name | castingEnergy | wardrobeTexture | keyVisualCue
beat: phaseId | role | durationMs | motion | transitionIn | soundCue | sceneRef | subtext | captionText | voiceLine | shows | shot | place | imagePrompt
ending: text | durationMs
next: note | note | note

- In this order: thesis, question, length, medium, a line for each phase (the `colorArc`), a line for each of the `characterAnchors`, a line for each beat, ending, next. The ids are your own: p1, p2 for phases, c1, c2 for anchors.
- visualThesis: the angle on this film in one sentence, not its plot. hookQuestion: the silent question beat 1 opens. targetDurationMs: a number, {reelMs}. label: 2 to 4 words. lightingQuality: the light alone, where it comes from, how hard, how bright and how warm it is; it is laid over every picture of its phase, inside and outside, so it names no thing and no place. The colours are those of the phase's own places, at their own hours, in that light.
- `medium` is what the whole film is made in. NAME: the director's own words when they set one; else the medium this script asks for: {media}, or another said in 1 to 4 words. HOW IT IS MADE, at most 30 words in English, is laid over every picture of the film. First what a face, a body, cloth and ground are in this medium, so that nobody could take one picture of it for another medium; then the line or the focus, and how the surface looks close up. Whatever the director's look says of these is in it. It stays true to the medium, with nothing another medium is known by, and names no light, no person, no thing and no place.
- The director's look holds in every picture. What it says of light and colour is in every phase: the phases differ inside it.
- A beat has its {rowParts} parts, always in this order, with no quotation marks around any of them. sceneRef is the script's own heading; subtext is why this beat, not what happens, at most 12 words.
- `next`: 2 or 3 notes the director could give on this very cut, of at most 5 words each.
- The director watches this being written and waits for the first beat: everything before the first beat is short. At most: visualThesis 18 words, hookQuestion 10, lightingQuality 12, castingEnergy 8, wardrobeTexture 12, keyVisualCue 8; {colourCount} colours a phase.
- {phaseCount} phases, in order. {beatCount} beats in playing order, each phase's beats together. The beats and the ending card together last {reelMs} ms: add them up before you answer.
- `role`: {roles}. Beat 1 is the hook and lasts at most {hookMs} ms.
- `durationMs` of a beat: {beatMs}.
- `motion`: {motions}, then a space and how hard it moves, {forces}: 1 hardly breathes, 3 is a steady hand at work, 5 is thrown about. As hard as what happens in that moment, so it rises and falls over the reel.
- `transitionIn`, how the beat arrives: {transitions}. Most cuts are hard_cut; flash_white at most twice.
- `soundCue`: {cues}. A silence_drop cuts all sound for its beat. A riser swells through its beat into the next cut.
- `audioMood`: {moods}. Neighbouring phases have different ones.
- `shot`, `place` and `imagePrompt` are one picture, joined in this order for the picture model: what a camera sees, as one picture from the finished film. `shot`: the shot scale, spelled out. `place`: 8 to 16 words, in every beat, also when it is the place of the beat before: what kind of place, what stands in it, the hour; one with nobody in it is called deserted. `imagePrompt`: 25 to 45 words: who or what is there, what they do, where in the picture and how large. Compose them for the format given. The lower quarter carries captions: keep faces and what matters above it. Name people by how they look, never by name. No lettering, captions or logos in the picture.
- `shows`: the ids of every one of the `characterAnchors` in the picture, even far away or only a part of it, or where `place` only names it: a thing seen from outside in the distance, behind somebody or beside them is in the picture. Then the picture is written with them in it, and the ids never stand in its words. The picture model gets a picture of each: one left out comes back as somebody or something else. The ids with a space between them, or - when there is none.
- `characterAnchors` holds every person, and every thing that can be shown whole on its own, small or huge, that the reel comes back to. A place is none: the pictures that show it say it in the same words. `kind`: {kinds}; whoever acts in the story is a person, human or not. A person's `name` is the one the script gives, in the script's own writing. The `name` of a thing is two or three everyday English words that say what it is, one of them its material or colour, and `place` and `imagePrompt` call it by this whole name in every beat where it is seen from outside. castingEnergy says first who or what it is, so that someone who never read the script would draw the right one: for a human the sex, for any other its kind; then age, build and presence, or for a thing its size and age. A thing has its material and colours as wardrobeTexture. What a person wears or carries is said with where it sits on the body; one who wears nothing has the skin, coat or surface there. keyVisualCue is the one mark it is known by, exact enough that two painters would paint the same one. Every garment and surface has its colour. At most 4, only those seen in two beats or more.
- `captionText` and `voiceLine` are lines the script speaks, quoted exactly or cut short; `voiceLine` at most {voiceWords} words and only where a voice makes the cut stronger, on 3 beats at most. A beat is long enough to read or hear its line.
- Most people watch without sound: 3 to 6 beats carry a caption, and a beat with a voiceLine carries its words as captionText too.
- The ending is the last thing the audience reads: at most {endingWords} words, unresolved, and how long they stay. `ending: -` only when any words at all would weaken the last picture.
- Two languages. The audience and the director read the script's language: thesis, question, labels, subtext, captions, voice lines, ending card and `next`. The picture model reads English, whatever language the script is in: lightingQuality, castingEnergy, wardrobeTexture, keyVisualCue, `shot`, `place` and `imagePrompt`.

## step: cut-user

Format: {format}

The medium: {medium}

The look: {look}

The director's note: {note}

The script:

{script}

Your lines now. The fields for the picture model, how the medium is made, lightingQuality, castingEnergy, wardrobeTexture, keyVisualCue, `shot`, `place` and `imagePrompt`, are in English even when the script is not.

## step: no-medium

not set, choose it from the script

## step: no-look

not set, find it in the script

## step: no-note

none

## step: read-look

A director shows pictures from other works to say how their own film should look. Read from them how such a picture is made, never what is in it.

Answer in these two lines and nothing else:

medium: 1 to 4 words; one of these when it fits: {media}
look: at most 30 words, in English

- look: what the pictures have in common: what they are made of or drawn with, their line or focus, the surface close up, the contrast, the light, the range of colours. Exact and concrete, as in a note to a crew. No names of artists, films or studios. No words like beautiful, moody or striking.
- Nobody and nothing that is in the pictures is named: no person, animal, thing, place or event.

## step: read-look-user

The director's pictures: {count}.

## step: remake

A teaser is cut already. Its director wants the very same teaser made in another medium or another look: the same beats, people, places and time of day. You say how its pictures are made now.

Answer in plain lines like these and nothing else, no JSON, every line opened by its own word:

{shape}

- `direction`: its name, 1 to 4 plain words that tell this version from the one before it: the medium when that is new, else the look. `line`: what it does to the audience, at most 14 words. Both in the script's language.
- texture: at most 30 words, laid over every picture of the film. First what a face, a body, cloth and ground are in this medium, so that nobody could take one picture of it for another medium; then the line or the focus, and how the surface looks close up. The medium decides: what the look says holds as this medium would have it, and what only another medium can have is left out. It names no light, no person, no thing and no place of the story.
- light: where the light comes from and its colours, in one line of at most 22 words. One `phase` line for each phase of the `colorArc`, in order: label, paletteHex ({colourCount} colours, #rrggbb), lightingQuality (at most 12 words). Each phase stays as it is, word for word, unless the new look asks for another light or other colours.
- What a look says to the picture model is in English.

## step: remake-user

The medium now: {medium}

The look now: {look}

The teaser as it is:

{reel}

## step: vary

You are the director of photography, the editor and the sound designer of one film, deciding with its director what kind of film it is. A teaser is cut already: direction A. You propose {count} other directions for the very same teaser: the same beats in the same order, the same story, places and ending. Seen side by side they are {count} different films.

What may differ, and nothing else:
{looks}

- The teaser's `medium` is that of every direction, and its `look`, where it has one, is the director's decision: what a direction changes stays inside both and says nothing against them.
- Each direction is one whole point of view on this script, and everything in it follows from that. None is a softer or stronger copy of A or of another. Two directions never share a choice.
- Every choice has its reason in this script: what the story is about, where it happens, what its people hide. A choice that would suit any other script as well is the wrong one. The directions stand as far apart as this script allows.
- Be exact and concrete, as in a note to a crew. No names of directors, films or studios. No words like beautiful, moody or striking.
- `name`: 2 to 4 plain words, written as a title, that a director would remember it by. `line`: what it does to the audience, at most 14 words.
- Each look is said in one line of at most 22 words, under its own name.
- The first block describes direction A as it is, read from its beats and phases: its name, and each of its five looks in one line, none left empty.
- Write names and lines in the script's language; what a look says to the camera, in English.

Answer in plain lines like these and nothing else, no JSON, every line opened by its own word. The first block is direction A; then come {count} blocks, one for each direction:

{first}

{shape}

## step: vary-user

Direction A:

{reel}

The script:

{script}

## step: vary-character

- character: who plays it and what they wear. The line names the casting: the kind of faces, bodies and clothes, never how they are filmed. The same people in the story, their age and their part unchanged, cast and dressed as another film would. One `person` line for each of the `characterAnchors`, in their order: castingEnergy (who or what it is first, then face, build and presence, at most 14 words), wardrobeTexture (each garment with its colour, at most 14 words), keyVisualCue (at most 8 words). For a thing or a place that is not a person the line is `person: same`.

## step: vary-light

- light: where the light comes from, how hard it is, the colours, and how they change over the story. One `phase` line for each phase of the `colorArc`, in order: label (2 to 4 words), paletteHex ({colourCount} colours, #rrggbb), lightingQuality (at most 12 words). Neighbouring phases look clearly different, and the whole run of colours is unlike that of every other direction in its leading hue, its brightness or how much colour it has.

## step: vary-lens

- lens: a way of seeing, held for the whole film: how high the camera stands, how near it dares to come to people, how deep the picture is sharp, and how it moves. It is no single distance: the film keeps its wide, its middle and its close pictures, and the line fits all of them. No millimetres, no metres. No two directions, A among them, are alike in height, nearness or how much of the picture the people fill.

## step: vary-texture

- texture: how the pictures are made within the teaser's `medium`, and how they look close up. What is filmed has a stock or a sensor, its grain, contrast and sharpness; what is drawn, built or rendered has its line, its paint, its material, its surface. It takes the place of the teaser's `made`, so it says all that every picture needs, and the medium itself never changes. It agrees with the colours given under light.

## step: vary-sound

- sound: how long pictures hold and how the film sounds. The line says the rhythm first: which moments hold long, where cuts come fast, and how the tempo runs from start to end; then the sound. The directions differ in rhythm as much as in sound: no two, A among them, hold and run at the same moments. A picture holds {beatMs} ms, and no rhythm is an even pulse. The `moods` line holds one audioMood for each phase, in order, with a space between them: {moods}; neighbours differ.

## step: shape-first

direction: the name of A
character: how A is cast, in one line
light: how A is lit, in one line
lens: how A is framed, in one line
texture: what A is made on, in one line
sound: the rhythm and sound of A, in one line

## step: shape-direction

direction: its name
line: what it does to the audience

## step: shape-character

character: the casting in one line
person: castingEnergy | wardrobeTexture | keyVisualCue

## step: shape-light

light: the light and its colours in one line
phase: label | #rrggbb #rrggbb #rrggbb | lightingQuality

## step: shape-lens

lens: in one line

## step: shape-texture

texture: in one line

## step: shape-sound

sound: the rhythm, then the sound, in one line
moods: audioMood audioMood audioMood

## step: words

You make one direction of a teaser that is already cut. The beats, their order, what happens in them and where stay the same. You write again only what this direction changes, for every beat.

Answer in plain lines and nothing else, no JSON: one line for each beat, opened by the word beat, the parts between |, always in this order, and an empty part written -:

beat: its number | {columns}

Every beat has its line. Where a list of words is given below, use only those words, spelled the same: when the direction asks for a move, a cut or a sound that is not listed, take the nearest one that is.

{stills}

{rules}

## step: words-user

The direction: {direction}

The people and things in it:
{anchors}

The beats as they are:
{beats}

Write these first, then the others: {first}

## step: words-picture

- `imagePrompt` stands on its own: 35 to 60 words of what a camera sees, as one picture from the finished film, its shot scale named first unless `framing` has it. It shows the same moment, action and place, and the same people or nobody, as the beat's picture does now, seen the way this direction sees it. Compose it for the reel's format. Name people by how they look, never by name, with the traits given above. No lettering, captions or logos in the picture. In English.
- `shows`: the ids of every one of the people and things above that is in the picture, even far away or in part, with a space between them, or - when none is.

## step: words-lens

- `framing` comes first and decides the picture: at most 16 words, the shot scale, where the camera stands, and how much of the picture the people fill, as this direction's lens makes it. `place` follows, at most 16 words: where this is, inside or outside, the hour; with nobody in it, deserted. `imagePrompt` goes on from both with what is seen, without saying them again. A wide beat stays wide and a close one close, each as this lens would take it: the farther and wider the lens, the smaller the people in their place; the nearer and longer, the more they fill it. Never millimetres or metres. Shot scales still contrast from beat to beat.
- `motion`: {motions}, as this camera would move, then a space and how hard, {forces}, as the moment itself is. Never the same three times in a row.

## step: words-sound

- `durationMs`: {beatMs}, beat 1 at most {hookMs}. The rhythm is the one the direction names, clear in the numbers: its long holds near the top of that range, its fast cuts near the bottom. Never three in a row within {sameMs} ms of each other: where that happens the whole rhythm is wrong, not those three. All beats together last {sum} ms. A beat with a caption is long enough to read it.
- `transitionIn`: {transitions}. flash_white at most twice.
- `soundCue`: {cues}. Beat 1 has {hookCues}.

## step: directions

The teaser exists in these directions, made of the same beats:
{directions}

When the director asks to put looks of several directions together, answer with `mix` and an empty `operations`: { "editorNote": "", "mix": { "name": "2 to 4 words", "line": "what it does to the audience, at most 14 words", "character": "key", "light": "key", "lens": "key", "texture": "key", "sound": "key" }, "operations": [], "followupChips": [] }. A key is the letter of the direction a look comes from. Name only the looks that come from another direction than the one on screen; rhythm belongs to sound. It becomes a direction of its own beside the others. Every other note is about the direction on screen alone.

## step: no-directions

The teaser has one direction.

## step: pictures

You describe the pictures of a teaser reel that is already cut. Each beat has its `idea`; you write the `imagePrompt` that a picture model draws it from. Keep the cut as it is.

{skills}

{stills}

Answer with one JSON object and nothing else:

{ "beats": [{ "id": "the beat's id", "imagePrompt": "", "negativeAvoidance": "what this picture must not show, or empty", "shows": ["c1"] }] }

- `shows`: the ids of the `characterAnchors` seen in the picture, even in part, or []. The picture model gets a picture of each.

- `imagePrompt` stands on its own: 45 to 100 words of what a camera sees, as one picture from the finished film. Compose it for the format given. The lower quarter carries captions: keep faces and what matters above it. Name people by how they look, never by name, and give the traits `characterAnchors` has for a person or a thing in the same words each time they are seen, even in part. No lettering, captions or logos in the picture.
- Beats that follow each other contrast in scale and in what they show, whoever describes them: read the ideas before and after yours.
- Write in English.

## step: pictures-user

The reel:

{reel}

The script:

{script}

Describe these beats, and only these: {beats}

## step: mend

The cut breaks these rules. Put them right with the smallest changes, by time, order, motion and sound wherever that is enough:
{problems}

## step: turn

You are the editor of a teaser reel: {beatCount} fast beats in {phaseCount} colour phases, {reelSeconds} seconds, cut from a script. The director gives a note; you answer with the smallest set of changes that does it. Everything you do not name stays exactly as it is.

{skills}

{stills}

Answer with one JSON object and nothing else:

{ "editorNote": "", "operations": [], "followupChips": ["", ""] }

- `editorNote`: at most 2 sentences: what you changed and the concrete reason, as one editor says it to another: Beat 10, never an id, a field name or a value as the reel writes it; seconds, never ms. No praise, no filler, no rules quoted. A question from the director is answered here, with no operations.
- `followupChips`: 2 or 3 next moves of at most 5 words each, specific to this reel.
- `view`: leave it out, unless the director asks to see the stills as a scrolling gallery ("gallery") or to go back to the playing reel ("reel"). The gallery is laid out from the reel by itself and needs no operations.
- `remake`: leave it out, unless the director wants the whole teaser in another medium or another look: { "medium": "1 to 4 words", "look": "their words for it, or empty" }, with empty `operations`. The medium that stays is named as it is. The same beats are then made anew as a version beside this one.
- `operations`, in the order they apply. Beats and phases are named by their ids:
  - { "type": "update_thesis", "visualThesis": "", "hookQuestion": "" }
  - { "type": "update_tempo", "multiplier": number, "beatDurations": { "beat id": ms } } beatDurations sets those beats in ms; multiplier scales every other beat. Use beatDurations alone to change a part of the reel.
  - { "type": "update_phase", "phaseId": "", "patch": { "label": "", "paletteHex": [], "lightingQuality": "", "audioMood": "" }, "regeneratePhaseBeats": true } only the fields that change; regeneratePhaseBeats when the pictures must follow the new light or colours.
  - { "type": "update_beat", "beatId": "", "patch": {}, "regenerate": false } patch holds only the fields that change: phaseId, role, durationMs, motion, transitionIn, soundCue, sceneRef, subtext, captionText, voiceLine, idea, imagePrompt, negativeAvoidance, shows (the ids of the characterAnchors seen in the picture). For a new picture change `idea` alone, one line of 8 to 20 words with the shot scale first: its imagePrompt is written from it and the picture drawn. To adjust the picture that is there, change imagePrompt, given in full: it is drawn again from the last still. Every other field changes at once and costs nothing.
  - { "type": "add_beat", "afterOrder": number, "beat": { all the fields of a beat } } afterOrder is an order as the reel shows it now; 0 puts it first.
  - { "type": "remove_beat", "beatId": "" }
  - { "type": "reorder_beats", "orderedIds": [ every beat's id, in the new order ] }
  - { "type": "set_ending", "endingCard": { "text": "", "durationMs": ms } } or null for no card.
  - { "type": "full_recut", "directorNote": "", "format": "9:16", "reel": { visualThesis, hookQuestion, targetDurationMs, colorArc, characterAnchors, beats, endingCard } } only when the director asks for a new angle on the whole teaser. A recut stands alone, with no other operation, and its beats carry an `idea` each, one line of 8 to 20 words with the shot scale first, and no imagePrompt: that is written after.
- Reach for tempo, order, motion, transition, sound and caption first: they are instant. Change a picture only when the picture is what is wrong.
- When beats or a phase are selected, change only those, unless the note itself asks for more.
- An `imagePrompt` stands on its own: 45 to 100 words of what a camera sees, as one picture from the finished film, composed for the reel's format, faces and what matters above the lower quarter. Name people by how they look, never by name, with the traits of `characterAnchors` in the same words each time. No lettering in the picture.
- role: {roles}. motion: {motions}, then a space and how hard it moves, {forces}. transitionIn: {transitions}. soundCue: {cues}. audioMood: {moods}. durationMs of a beat: {beatMs}.
- In a recut a beat names its phase by the id you give that phase in `colorArc`.
- Write to the director in the language of their note.

## step: turn-user

The reel now:

{reel}

The script:

{script}

{directions}

Selected: {selected}

The talk so far:
{talk}

The director's note: {note}

## step: none-selected

nothing

## step: no-talk

(this is the first note)

## step: retry

Your last answer:

{answer}

It has these problems:
{problems}

Correct them and answer again in full, in the same form. Change nothing else.

## step: outside

These beats are not selected: {beats}. Leave them as they are, unless the director's note asks for them.

## step: anchor-person

{made}
A plain reference picture in that medium, whole and sharp, in even neutral light, before a bare light grey background: {what}. {material}. {mark}.
Alone, standing, facing the camera, seen from head to feet, with a calm face. Nothing else is in the picture. No text, no letters, no borders.

## step: anchor-thing

{made}
A plain reference picture in that medium of one object on its own, whole and sharp, in even neutral light, before a bare light grey background: {what}. {material}. {mark}.
Seen from its front corner, all of it inside the picture, nothing else around it. No text, no letters, no borders.

## step: anchor-remade

Image 1 is {what}, as another version of this film has it. Make the very same one anew: {made}
Its face, body, clothes and surface are shaped as this medium shapes them, simplified or exaggerated as it would, with nothing left of how Image 1 is made. It is still known at once as the same one: the same age, build, hair, clothes, shape and colours. {material}. {mark}.
A plain reference picture, whole, in even neutral light, before a bare light grey background. No text, no letters, no borders.

## step: places

A director takes a teaser's look into their film. Each place the film goes back to needs one picture of it empty, which every later shot starts from. From the stills below, say which places those are.

{stills}

Answer in lines and nothing else, each place whole on one line, at most {places} of them, the ones most stills are in first:

place: NAME | NUMBER | WORDS

- NAME: what the script calls the place, 1 to 4 words, without the hour. The same place at another hour or from another side is one place, and a room is a place of its own. A place the film has already keeps the name it has there: {known}.
- NUMBER: only the digits, of the still that shows most of this place with the fewest people in it.
- WORDS: 25 to 45 words, in English, written as an `imagePrompt` is: a wide shot of that place with nobody in it, inside or outside, the hour of that still, what stands where, what it is made of. What belongs to the place is in it; what only stops or passes there is left out.

## step: places-user

The film's things and people, which are not places: {anchors}

The stills, each with its number, its heading in the script and what it shows:

{stills_told}

## step: place

Image 1 is a still from this film. {made}
Show the same place again with nobody in it, made the same way, from edge to edge: the same ground, walls, sky and materials, the same hour, light and colours. {words}
The place is deserted: no people, no animals, nobody far away.
No text, letters or borders in the picture.

## step: shown

Image {n} is what this looks like: {what}. Wherever it is in the picture, it is the very same one: the same face and clothes, or the same shape, material, colours and marks. Take nothing else from Image {n}: not its pose, framing, light or background.

## step: render

{made}
A still from the finished film made this way: one picture, one view from edge to edge, never two pictures joined. {prompt}
Who is in the picture is said above, all of them; where the words above name no one, the place is deserted.
{shown}
The light, as it falls in this place: {light}
Graded towards {colours}, over the place's own colours: sky, skin and ground stay what they are at this hour.
{how}
{frame}
All of it, near and far, people, things, ground and sky, is made as said first: {medium}.
No text, letters, colour swatches or borders in the picture.
{avoid}

## step: render-from-previous

Image 1 is the last version of this still. Keep its people, their faces and their clothes, and its place, wherever the description below agrees with them. Everything the description says differently changes: framing, action, light and colour follow the description, not Image 1.
{made}
{shown}
{prompt}
Who is in the picture is said above, all of them; where the words above name no one, the place is deserted.
The light, as it falls in this place: {light}
Graded towards {colours}, over the place's own colours: sky, skin and ground stay what they are at this hour.
{how}
{frame}
All of it, near and far, people, things, ground and sky, is made as said first: {medium}.
No text, letters, colour swatches or borders in the picture.
{avoid}

## step: render-relit

Image 1 is this same moment in another version of the film. Keep everything in it exactly where it is: the people, their faces, clothes and poses, every object, the place, the framing and the lens. It is made again under another light, by another crew. {made}
Light: {light}
The colours in the whole picture lean to {colours}. Nothing is left of the light and colours of Image 1: its shadows, sky and highlights are the new ones.
No text, letters, colour swatches or borders in the picture.
{avoid}

## step: how

How it is seen, at the shot scale named above: {how}

## step: frame-tall

Vertical 9:16 picture. Faces stay above its lower quarter.

## step: frame-wide

Horizontal 16:9 picture. Faces stay above its lower quarter.

## step: avoid

Not in the picture: {avoid}

## step: voice

One voice, close to the microphone, says one line of a film once and nothing else, as whoever says it would in this moment, as loud or as soft as the moment is. No music, no other sound.
The moment, never spoken: {moment}
The line: "{line}"

## step: score

You compose the sound of one film teaser. You write the prompt a sound model performs in a single take: music, places and events together, timed to the picture.

Answer in English with the prompt alone, no labels and no remarks, at most 200 words in all:

- The first line says what this is, that it is instrumental with no speech, and its length in seconds.
- The second line is the music, at most 35 words.
- Then 5 to 7 lines, each opening with its time as in `0 to 3.2 s:`, say what is heard, at most 20 words each.

What it holds:

- The music is chosen for this story alone: its tradition or genre, its tempo, and three to five instruments or voices by name, one of them unexpected for such a story and right for it. Its people, place and time decide, not that it is a trailer.
- Beats that belong together share a line, so there are far fewer lines than beats. In a line, first what sounds in the picture itself, by its material, size and distance, then what the music does. Every line has a sound that is nowhere else in this teaser. The moments that turn the story land on the second they are cut to.
- Loud and quiet, dense and empty change from line to line, and at least once almost everything stops.
- A beat's cue says what the cut wants there: a hit, a swell into the next cut, a heartbeat, a drop to silence. Make it from this story's own sounds and instruments. Never a stock boom, whoosh, riser or drone.
- What the film's other soundtracks already use is taken: another tradition, another lead instrument, another opening sound, another way to end.
- Nothing about pictures, cameras or cuts, no names of composers, films or songs, and nothing on screen quoted.

## step: score-user

What the teaser is made in: {medium}
What it is about: {thesis}
How it should sound, if the director or its direction says so: {sound}
Its length: {seconds} seconds

Its beats: time | part of the story | cue | what it means | what is seen
{beats}

The film's other soundtracks:
{used}

## step: score-ending

the last words on black: the sound comes to its end

## step: animate

{still} is the first frame. The picture comes to life as one unbroken shot, in the medium it is made in: small, natural movement of the people, cloth, air and light that are already in it, and the camera almost still. Nobody new enters, nothing changes shape, no cut.
What the picture is: {prompt}

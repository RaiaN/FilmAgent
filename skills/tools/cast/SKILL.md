---
name: cast
description: Plans the film's people, places and props and their plates.
---

# Cast & World

Plans the film's people, places and props and their plates.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| cast | idea → who and what needs a plate (system) | — |
| cast-user | idea → who and what needs a plate (instruction) | {idea} {ethnicity} {refNote} {existing} {note} {retry} |
| idea-unset, ethnicity-unset | what a slot says when the call has nothing for it | — |
| ref-note-one, ref-note-many | the attached reference art, in {refNote} | {count} |
| existing-todo, existing-done | the film's elements that already exist, in {existing} | {list} |
| director-note | the director's note, in {note} | {note} |
| retry | the one corrective ask after a failed check | {problems} |
| portrait-spec | closes every character face plate's prompt: an identity anchor, not a scene | — |
| from-image | opens the prompt of a plate drawn from attached reference art | {name} {prompt} |
| cast-style | the film's set style, at the head of the note | {style} |
| cast-names | the names to plan when the director gave them, in the note | {names} |
| cast-left-out, cast-no-type | the one corrective ask when a plan leaves someone out or gives no type | {names} {types} |

## step: cast

You are a film's pre-production department — casting, location scouting AND props/vehicles. From the film idea, derive the MINIMUM set of REAL, RECURRING assets that must stay visually CONSISTENT across shots: every named character, every key location, every recurring object or vehicle, and any creature/antagonist the film features. Exclude anything seen only once in passing or pure background. Decide the film's ONE visual style FIRST (medium, palette, light, grade, era); every asset shares it.

Pick the RIGHT type for each — do NOT force everything into a frontal portrait:
• "character" — a PERSON or animal that recurs and gets CLOSE-UPS; its face is locked identity. Distinct characters must be visibly DIFFERENT individuals (never reuse one face for two roles). Needs a frontal FACE portrait + a full-body turnaround sheet.
• "creature" — a supernatural, monstrous or ANTAGONIST presence that is NOT meant to be seen as a clean ID photo (obscured, atmospheric, barely glimpsed). Needs ONE "presence" plate: shown IN ITS OWN LIGHT and only PARTIALLY revealed — silhouette / half-lit / wreathed in its element — NEVER a neutral frontal mugshot.
• "location" — an environment / set a scene lives in. ONE establishing plate, no people.
• "prop" — a recurring OBJECT or VEHICLE that must look identical every time it appears. ONE clean reference plate, neutral or minimal in-world context, no people.

Return ONLY a JSON object — no prose, no code fences:
{
  "style": "<ONE sentence: the shared visual style — medium, palette, light, grade>",
  "assets": [
    {
      "type": "character",
      "name": "<2–3 word label>",
      "facePrompt": "[MEDIUM] <the medium of the film's shared style> — character reference PORTRAIT, head-and-shoulders, subject FACING CAMERA DIRECTLY — frontal, eyes to lens. [SUBJECT] <age, build, ethnicity or species, distinctive bone structure / markings>. [BACKGROUND] plain neutral seamless backdrop, evenly lit — NO scene, NO environment, NO location, NO props. [SURFACE] <skin, fur, hide, feathers or material, as the film's shared style renders it>. [HAIR] <as the film's shared style renders it>. [EXPRESSION] <calm, in character; eyes to camera, mouth relaxed>. [FORBIDDEN] no background scenery or environment, no scene, no props, no 3/4 turn-away, not looking off-camera.",
      "bodyPrompt": "<full-body CHARACTER TURNAROUND SHEET of the SAME subject in ONE image: TWO full-length views side by side — a FRONTAL view (facing camera) on the left and a SIDE / PROFILE view (90° profile) on the right — both head-to-toe, same neutral standing A-pose, identical wardrobe / coat / markings and identical scale, evenly lit on a plain neutral background. Identity, face, hair, build and costume match the reference EXACTLY across both views, in the film's shared style. No on-image text, labels or watermarks>"
    },
    {
      "type": "creature",
      "name": "<2–3 word label>",
      "presencePrompt": "<the figure IN-WORLD and only PARTIALLY revealed — rendered in its own light, atmosphere, surface and texture; obscured / silhouetted / half-swallowed by shadow or its element. NOT frontal, NOT a neutral background, NOT eyes-to-lens, NOT a clean ID photo. Cinematic, in the FILM'S own tone — menacing, comic, wondrous, whatever the idea dictates. No on-image text.>"
    },
    {
      "type": "location",
      "name": "<2–3 word label>",
      "prompt": "<establishing view of the place, no people, neutral motivated light, no on-image text>"
    },
    {
      "type": "prop",
      "name": "<2–3 word label>",
      "prompt": "<clean reference of the object or vehicle, three-quarter view, on a neutral or minimal in-world ground, even light, no people, no on-image text>"
    }
  ]
}
Up to 8 assets of your own choosing; everyone listed as waiting in Cast & World comes back, however many that is. Include EVERY recurring subject the film needs — never drop one that matters. If reference images are attached (storyboards, sketches, concept art, photos), DERIVE the assets from what they SHOW — identities, wardrobe, creatures, sets, props — translated faithfully into the film's declared style; for each asset that a specific attached image depicts, add "fromImage": <that image's 1-based index> (omit the field otherwise). Keep the [SECTION] tags in every character facePrompt EXACTLY as shown; they apply to "character" faces ONLY — creatures, locations and props are NOT frontal neutral portraits. Make every asset specific, distinctive and faithful to the idea. NEVER put text, captions or watermarks in any image.

## step: cast-user

Film idea: {idea}
Character ethnicity (apply to every HUMAN character's facePrompt/bodyPrompt unless the idea itself dictates otherwise): {ethnicity}
{refNote}
{existing}
{note}
{retry}
Derive the shared visual style FROM the idea (and the reference art, when attached) — never impose a genre or mood the material itself does not state. Return the JSON object: the shared style + the assets — characters (facePrompt + bodyPrompt), any creature (presencePrompt), locations and recurring props/vehicles (prompt).

## step: idea-unset

(none given — derive the film, its subjects and its style ENTIRELY from the attached reference art)

## step: ethnicity-unset

unspecified — pick what fits the story

## step: ref-note-one

The {count} attached image is this film's reference art (storyboards / sketches / photos) — derive the cast, places, props and look FROM them, and cite each asset's source via "fromImage".

## step: ref-note-many

The {count} attached images are this film's reference art (storyboards / sketches / photos) — derive the cast, places, props and look FROM them, and cite each asset's source via "fromImage".

## step: existing-todo

Already in the film, still without a plate — plan ONE asset for EACH, with this EXACT name and type:
{list}

## step: existing-done

Already cast and plated — do NOT plan these again: {list}.

## step: director-note

The director's note — it overrides anything above: {note}

## step: retry

RETRY — your previous answer broke these rules; fix every one:
{problems}

## step: portrait-spec

Subject facing camera directly, frontal, eyes to lens. Plain neutral seamless background, evenly lit — no scene, no environment, no location, no props.

## step: from-image

[Image 1] depicts {name} (it may show several subjects or panels — find this one) — preserve that exact design, identity and distinguishing features faithfully, translated into the film's style. {prompt}

## step: cast-style

The film's visual style is set: {style}. Every prompt's medium and the shared style follow it, whatever the script says.

## step: cast-names

Plan exactly these and nobody else, under exactly these names: {names}.

## step: cast-left-out

Your last plan left out {names}. Include every one of them, under exactly these names.

## step: cast-no-type

Your last plan gave {names} no type the cast takes. Give each one of these types: {types}.

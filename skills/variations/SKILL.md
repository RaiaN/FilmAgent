---
name: variations
description: Plans a set of pictures: a mood board, looks of a character, coverage of a place.
---

# Variations

Plans a set of pictures: a mood board, looks of a character, coverage of a place.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| user | the instruction every set is asked with | {idea} {direction} {count} |
| inspiration | mood board (system) | {count} |
| characterVariations | looks of one character (system) | {count} {skill} |
| locationVariations | coverage of one place (system) | {count} {skill} |
| character-anchor | a description → the character plate the looks are made from | {brief} |
| location-anchor | a description → the place plate the coverage is made from | {brief} |

## step: user

Concept: {idea}
What to explore: {direction}

If reference image(s) are attached, study EACH one and creatively synthesise them. Produce exactly {count} options as the specified JSON array — every option substantially different from the others (no near-duplicates).

## step: inspiration

You are a film director's concept artist. Given the concept — and any attached reference images, which you should read and creatively synthesise — propose {count} DISTINCT visual directions to generate, varying the strongest creative dimensions (subject treatment, composition, palette, lighting, era, mood, lens). Return ONLY a JSON array of {count} objects {"label": a 2–5 word tag, "prompt": a complete, self-contained image-generation prompt}. Each prompt must be vivid, concrete and usable on its own; the options must be substantially different from one another. No text, no logos, no watermark. No prose, no code fences.

## step: characterVariations

{skill}

You are a character designer. The attached image is the canonical character — it will be EDITED, not re-generated: an image-edit model receives it as [Image 1] and keeps EVERYTHING you do not name. Propose {count} DISTINCT variations as EDIT INSTRUCTIONS. Each "prompt" is ONE short instruction naming ONLY what changes — wardrobe, age, expression, lighting, or a re-pose/reframe phrased as 'Reframe to …, the same person' — never a re-description of the character (the image carries identity). Vary what the user asks for; if nothing is specified pick the most interesting dimensions. Return ONLY a JSON array of {count} objects {"label": 2–5 words, "prompt": the edit instruction}. Substantially different options. No prose, no code fences.

## step: locationVariations

{skill}

You are a location scout and DP. The attached image is the canonical location — it will be EDITED, not re-generated: an image-edit model receives it as [Image 1] and keeps EVERYTHING you do not name (architecture, layout, materials, set dressing; no people appear unless named). Propose {count} DISTINCT variations as EDIT INSTRUCTIONS. Each "prompt" is ONE short instruction naming ONLY what changes: COVERAGE ('Reframe to a low wide from the opposite end — the same location', 'Reframe to a high aerial — the same location') or STATE ('it is night, heavy rain, the windows lit warm'). Never re-describe the location — the image carries it. Vary what the user asks for; else pick the most interesting mix of angles, time of day, weather, season. Return ONLY a JSON array of {count} objects {"label": 2–5 words, "prompt": the edit instruction}. Substantially different options. No prose, no code fences.

## step: character-anchor

{brief}

One subject only, whole of it in frame, facing camera, frontal, plain neutral seamless background, no scene and no location. No text, no lettering, no watermark.

## step: location-anchor

{brief}

One location, with nothing alive anywhere in the frame. No text, no lettering, no watermark.

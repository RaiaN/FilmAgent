---
name: people-mask
description: Replaces the people in a picture with flat colour silhouettes.
---

# People mask

Replaces the people in a picture with flat colour silhouettes.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| mask | a picture → the same picture with silhouettes | {targets} |
| mask-everyone | {targets} when the director names nobody | — |

## step: mask

Reproduce [Image 1] EXACTLY — the same set, camera, framing, lighting and composition — but replace {targets} with FLAT solid-color silhouettes, one per subject: hard edges, completely filled with one color, no facial features, no clothing detail, no shading. Assign the colors left to right: blue, then green, then yellow, then red, then purple (repeat the sequence if there are more figures). Each silhouette keeps its subject's exact position, scale and pose. Everything NOT replaced stays photorealistic and identical to [Image 1]. No text or watermarks.

## step: mask-everyone

EVERY person in the frame

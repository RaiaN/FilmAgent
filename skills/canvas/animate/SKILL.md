---
name: animate
description: Opens a take's prompt with the camera and lens the card was given.
---

# Animate

Opens a take's prompt with the camera and lens the card was given. A setting the card leaves empty adds nothing.

Each `## step:` section is the text of one clause. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| camera | the camera move | {camera} |
| lens | the lens | {lens} |
| focal-length | the focal length | {focalLength} |
| aperture | the aperture | {aperture} |

## step: camera

Camera move: {camera}

## step: lens

Lens: {lens}

## step: focal-length

Focal length: {focalLength}

## step: aperture

Aperture: {aperture} (control depth of field accordingly)

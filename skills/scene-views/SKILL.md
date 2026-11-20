---
name: scene-views
description: Writes the edit that turns a place's plate into the view a shot needs.
---

# Scene views

Writes the edit that turns a place's plate into the view a shot needs.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| view | a place + a camera position → the edit instruction | {place} {from} {landmarks} |

## step: view

The exact place in [Image 1] — {place} — seen from a different camera position: {from}.
It is the same place: the same walls, surfaces, colours, props, set dressing and light as [Image 1]. Its fixed things stay where they are: {landmarks}. Turning the camera moves them in the frame; it never moves them in the room.
No people. A photographic, cinematic frame at eye height with natural perspective.

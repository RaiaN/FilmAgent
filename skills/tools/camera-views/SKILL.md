---
name: camera-views
description: The edit that draws one camera view of a shot: its place's plate seen from that camera's position, same place and light, no people.
---

# Camera views

The edit that draws one camera view of a shot: its place's plate seen from that camera's position, same place and light, no people.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| view | a place + a camera position → the edit instruction | {place} {from} {landmarks} |

## step: view

The exact place in [Image 1] — {place} — seen from a different camera position: {from}.
It is the same place: the same walls, surfaces, colours, props, set dressing and light as [Image 1]. Its fixed things stay where they are: {landmarks}. Turning the camera moves them in the frame; it never moves them in the room.
No people. The frame is rendered in the same style as [Image 1], from exactly that camera position, with natural perspective.

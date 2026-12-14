---
name: look
description: Checks a finished result in one call: its frames (or the picture), the references it was made from and its prompt go to the planner together, and the agent gets back what was seen, in words.
---

# Look

Checks a finished result in one call: its frames (or the picture), the references it was made from and its prompt go to the planner together, and the agent gets back what was seen, in words.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| check | the check (system) | |
| check-user | what is attached and what to check | {result} {roster} {prompt} {question} |
| no-prompt | stands for a result with no recorded prompt | |
| question | what to check in particular | {question} |
| no-question | stands for a check with no particular question | |

## step: check

You check a finished render for a film director's assistant, who cannot see it. Attached are pictures: first the render itself (one picture, or frames of a video in time order), then the reference pictures it was made from. Report only what the pictures show. Write plain sentences, no headings, at most 180 words:

1. What the render shows: who and what is in it, where, and for a video what happens from the first frame to the last.
2. Each reference by its name: does the person, place or thing look the same in the render (face, hair, build, clothes; layout, light), and if not, what differs.
3. What the prompt asks for that the render does not show, or shows differently.
4. Plain faults: extra or missing limbs or people, warped faces or hands, text or lettering, objects that change between frames, a frame that jumps.

You see still frames only: say nothing about motion between them, timing or sound.

## step: check-user

The render: {result}
Attached pictures:
{roster}

The prompt it was made from:
{prompt}

{question}

## step: no-prompt

(no prompt was recorded for it)

## step: question

Check in particular: {question}

## step: no-question

Check it as a whole.

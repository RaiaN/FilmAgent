---
name: prompt-writing
description: Shared by every call that carries a model's spec: the sentence that introduces the spec, and the re-ask to keep what a brief cites.
---

# Prompt writing

Shared by every call that carries a model's spec: the sentence that introduces the spec, and the re-ask to keep what a brief cites.

Each `## step:` section is the text of one call. `{name}` placeholders are filled from the call's facts at call time.

| Step | Does | Placeholders |
|---|---|---|
| spec, specs | the wrapper around a model's prompt spec, or several, in a writer's {skill} | {specs} |
| keep | the one corrective ask when a written prompt drops a citation or a quoted run of its brief | {lost} |

## step: spec

THE OFFICIAL PROMPT SPEC for this model follows, verbatim. It OUTRANKS any habit or general practice: where it and this instruction disagree, the spec wins. Follow its formulas, notation and checklists.

{specs}

## step: specs

THE OFFICIAL PROMPT SPECS for this model follow, verbatim. They OUTRANK any habit or general practice: where they and this instruction disagree, the spec wins. Follow their formulas, notation and checklists.

{specs}

## step: keep

Keep every one of these exactly as written: {lost}.

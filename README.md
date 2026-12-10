<p align="center"><img src="docs/media/readme-hero.jpg" alt="FilmAgent: the director's session on the left, a 4K take of the film on the right"></p>

<h1 align="center">FilmAgent</h1>

<p align="center"><b>AI co-pilot for filmmakers.</b><br>
From your script to cast, shot design, takes and the cut, in one project.<br>
You ask in plain words; the agent does the steps and you make the picks.</p>

<p align="center"><img src="docs/media/readme-reel.gif" width="720" alt="Four shots of Golden Hour, a film made in FilmAgent"></p>

<p align="center"><sub>"Golden Hour": four shots from a one-page script, cast with Seedream 5.5 and shot with Seedance 2.5, finished at 4K.</sub></p>

<img src="docs/media/readme-film.jpg" alt="Stills from the four shots of Golden Hour">

<img src="docs/media/readme-what.png" alt="What it does: break down, cast, design, shoot, edit. A film in four messages.">

## How it works

FilmAgent is an agent loop built on Pi. There is no fixed pipeline: for each request the planner picks one film tool, looks at frames of what came back, and decides the next step until it can report. Studio and Canvas open the same film, so work started in chat can be finished by hand.

<img src="docs/media/readme-pipeline.png" alt="FilmAgent pipeline: the agent harness and its tools, the cloud project, Studio and Canvas">

| | |
|---|---|
| **29 film tools** | Shot list, cast, variations, layout, storyboard, previz, video, edit, finish, assemble. Each returns a named result (R for pictures, T for takes) that carries its shot number. |
| **Your script** | The script is yours: paste it or open a file. The agent breaks it down and works from it; it does not write one. Takes and pictures need no script at all. |
| **Skills** | Every prompt is a plain file under [`skills/`](skills): each model's prompt spec, each tool's prompts and the agent's own method. Change them or add your own. |
| **Run rules** | Checked in code: 60 tool calls per request, a render's prompt must come from the prompt-writing step, a failed render is reported and never retried silently. |
| **You decide** | Every step shows as it happens. Add a note while it works, stop it, pick or reject results. |

## In the app

The session is on the left. On the right, three tabs: Generations, Script and FilmJam.

| | |
|---|---|
| <img src="docs/media/readme-shots.jpg" alt="Script tab: the film as numbered shots"> | <img src="docs/media/readme-plate.jpg" alt="Generations: a cast plate"> |
| **Shots.** The script as numbered shots: 010, 020, 030. | **Cast.** One plate per person and place, reused by name. |
| <img src="docs/media/readme-filmjam.jpg" alt="FilmJam: a top-down layout with people, set pieces and three cameras"> | <img src="docs/media/readme-storyboard.jpg" alt="Generations: a marker storyboard for shot 010"> |
| **FilmJam (optional).** Who stands where, how they move, and each camera, in three passes you can change by hand. | **Storyboard.** Each shot as marker sketches before anything is filmed. |

## Where it fits in a studio

<img src="docs/media/readme-team.png" alt="FilmAgent at the centre of an AI film studio: storyboard artists, directors and ADs, AI artists, supervisors">

## Models

| | |
|---|---|
| Video | Seedance 2.5: takes up to 30 s with sound, 480p drafts, 1080p or 4K finals. Seedance 2.5 Flash and Seedance 2.0 selectable. |
| Images | Seedream 5.5 by default: 4K UHD (3840×2160) and multi-aspect-ratio images up to 8.3 MP. Seedream 5.0 Pro selectable. |
| Planner | FilmAgent's session runs on DeepSeek V4.1 Flash unless the film picks one; tool prompts run on Seed 2.1 Turbo by default. Seed-SC and Seed-Evolving are selectable. |
| Sound | Seed Audio 1.0 on the Canvas. Seedance takes come with their own sound. |

Each model slot is an environment variable on BytePlus ModelArk. An empty slot is an error that names its variable; nothing falls back to another model.

## Run it

Needs Node 18+ and a BytePlus ModelArk account with a TOS bucket.

```bash
git clone git@github.com:RaiaN/FilmAgent.git && cd FilmAgent
npm install
cp .env.example .env.local
NODE_USE_SYSTEM_CA=1 npm run dev
```

Fill in `.env.local` before starting: the ModelArk API key and base URL, the model slots, and the TOS keys, bucket and region. [`.env.example`](.env.example) explains each one.

Open http://localhost:3000. Deploying for a team: [DEPLOYMENT.md](DEPLOYMENT.md).

## Canvas agents

<img src="docs/media/cast-world.png" alt="Cast & World: identity plates for every character, place and prop">
<img src="docs/media/character-variations.png" alt="Character Variations: new looks, same face">
<img src="docs/media/storyboard.png" alt="Storyboard: one row per shot, with its opening frame">
<img src="docs/media/shot.png" alt="Shot: prompt and references in, takes out">
<img src="docs/media/video-edit.png" alt="Video Edit: keep the shot, change what you name">
<img src="docs/media/final-cut.png" alt="Final Cut: pick takes, render the film">

<sub>README diagrams are drawn in code: sources in <code>docs/art/readme</code>, Canvas illustrations from <code>npx electron docs/art/render.js</code>.</sub>

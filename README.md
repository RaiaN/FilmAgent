<p align="center"><img src="docs/media/readme-hero.jpg" alt="FilmAgent: the director's session on the left, a 4K take of the film on the right"></p>

<h1 align="center">FilmAgent</h1>

<p align="center"><b>AI co-pilot for filmmakers.</b><br>
From your script to cast, shot design, takes and the cut, in one project.<br>
You ask in plain words; the agent does the steps and you make the picks.</p>

<p align="center"><a href="docs/media/readme-showcase.mp4"><img src="docs/media/readme-showcase.gif" width="720" alt="FilmAgent showcase: teaser shots, then a random film script drawn in the Concept tab"></a></p>

<p align="center"><sub>One random script to a teaser in the Concept tab. <a href="docs/media/readme-showcase.mp4">Watch the 25-second video with sound</a>.</sub></p>

<p align="center"><img src="docs/media/readme-reel.gif" width="720" alt="Four shots of Golden Hour, a film made in FilmAgent"></p>

<p align="center"><sub>"Golden Hour": four shots from a one-page script, cast with Seedream 5.5 and shot with Seedance 2.5, finished at 4K.</sub></p>

<img src="docs/media/readme-film.jpg" alt="Stills from the four shots of Golden Hour">

<img src="docs/media/readme-what.png" alt="What it does: break down, cast, design, shoot, edit. A film in four messages.">

## How it works

FilmAgent is an agent loop built on Pi. There is no fixed pipeline: for each request the planner picks one film tool, reads what came back, and decides the next step until it can report. It looks at the frames of a result when you ask. Studio and Canvas open the same film, so work started in chat can be finished by hand.

<img src="docs/media/readme-pipeline.png" alt="FilmAgent pipeline: the agent harness and its tools, the cloud project, Studio and Canvas">

| | |
|---|---|
| **29 film tools** | Shot list, cast, variations, blockout, storyboard, video, edit, finish, assemble. Each returns a named result (R for pictures, T for takes) that carries its shot number. |
| **Your script** | The script is yours: paste it or open a file. The agent breaks it down and works from it; it does not write one. Takes and pictures need no script at all. |
| **Skills** | Every prompt is a plain file under [`skills/`](skills): each model's prompt spec, each tool's prompts and the agent's own method. Change them or add your own. |
| **Run rules** | Checked in code: 60 tool calls per request, a render's prompt must come from the prompt-writing step, a failed render is reported and never retried silently. |
| **You decide** | A task of several steps shows its steps first: switch any off, then run. Each result waits for your approval before the next step uses it. Say what to change at any point, or stop. |

## In the app

The session is on the left. On the right, three tabs: Generations, Concept and FilmBlock.

| | |
|---|---|
| <img src="docs/media/readme-teaser.jpg" alt="Concept tab: a teaser on a large stage, its other directions beside it at the same moment"> | <img src="docs/media/readme-plate.jpg" alt="Generations: a cast plate"> |
| **Teaser.** The script as a 15 to 30 second reel of stills with motion, captions and sound, cut in four directions. Set the medium (live action, 2D, 3D, stop-motion, anime or your own) and the look, in words or from pictures. Choose what varies: character, light and colour, lens and distance, texture, sound. Compare them beat by beat, mix them, change any beat by hand or tell its agent. Use one in the film: its look, cast, places and pictures. Save it as an MP4. | **Cast.** One plate per person and place, reused by name. |
| <img src="docs/media/readme-filmblock.jpg" alt="FilmBlock: a shot blocked out in 3D, seen through its camera, with the cut between three cameras on the timeline"> | <img src="docs/media/readme-storyboard.jpg" alt="Generations: a marker storyboard for shot 010"> |
| **FilmBlock (optional).** A shot blocked out in 3D from its text and your references: people, moves, cameras and cuts. Change it by hand or tell its agent. | **Storyboard.** Each shot as marker sketches before anything is filmed. |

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

Needs Node 22.19 or newer and a BytePlus ModelArk account with a TOS bucket. FilmAgent's agent comes with `npm install`; there is nothing else to set up for it.

```bash
git clone git@github.com:RaiaN/FilmAgent.git && cd FilmAgent
npm install
cp .env.example .env.local
NODE_USE_SYSTEM_CA=1 npm run dev
```

Fill in `.env.local` before starting: the ModelArk API key and base URL (a standard ModelArk key, not an Agent Plan or Coding Plan one), the model slots, and the TOS keys, bucket and region. [`.env.example`](.env.example) explains each one.

Open http://localhost:3000. Deploying for a team: [DEPLOYMENT.md](DEPLOYMENT.md).

## License

[MIT](LICENSE)

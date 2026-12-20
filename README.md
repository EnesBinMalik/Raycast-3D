# RayCast 3D

**A browser-built real-time DDA raycasting engine (DDA = Digital Differential Analysis) wrapped in a 5-sector cyber labyrinth game, with procedural textures, a live radar HUD given by Web Audio API sound synthesis.**

[![Live Demo](https://img.shields.io/badge/live-GitHub%20Pages-blue)](https://enesbinmalik.github.io/Raycast-3D/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](https://react.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)

## Features

- **Real-time DDA raycasting engine** — zero external 3D libraries; walls, floors and ceiling are raycast per column, with a z-buffer and 2.5D sprite billboard rendering.
- **5 hand-crafted sectors** — intro corridor, data node and further cyber labyrinths with walls, hazards, core monoliths, keys, repair cells, drones and an exit gate.
- **Security drones** — patrolling drones with field-of-view sight cones and line-of-sight ray checks; damaging drones damage the player.
- **Quantum keys & exit portal** — collect all keys in a sector to unlock the exit portal.
- **HUD** — health, energy, keys collected, sector progress, elapsed time, best run time (persisted in localStorage) and a live radar of the sector.
- **Controls** — `W`/`↑` forward, `S`/`↓` back, `A`/`←` turn left, `D`/`→` turn right, `Q` strafe left, `E` strafe right, `Shift` sprint (reduced FOV + faster movement, drains energy), `P` or `Esc` pause, `M` mute.
- **Mouse look** — drag to look, double-click the canvas to request pointer lock, look delta from mouse movement while locked.
- **Touch controls** — on-screen buttons for movement, turning and sprint.
- **Sound** — procedural Web Audio API synth for footsteps, key pickups, drone alerts and UI feedback.

## Tech Stack

- [React 19](https://react.dev) + [TypeScript](https://www.typescriptlang.org)
- [Vite 8](https://vite.dev) + [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react)
- Tailwind CSS 4 via `@tailwindcss/vite`
- [lucide-react](https://lucide.dev) icons

## Getting Started

Prerequisites: **Node.js 20+** and npm.

```bash
npm install
npm run dev
```

Other scripts:

- `npm run build` — production build into `dist/`
- `npm run lint` — TypeScript type check (`tsc --noEmit`)

## Deployment

The included GitHub Actions workflow (`.github/workflows/deploy.yml`) installs dependencies, builds the project and publishes the `dist` folder as a GitHub Pages site.

---

Developed & Engineered by Enes Öztürk

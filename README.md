# PRIMEVAL: Night of Giants

A cinematic, night-time open world full of dinosaurs that runs in the browser. There's no fighting, no survival and no story. You walk through jungle, plains, swamp, highlands and a living volcano by lantern light.

## Play locally

You need [Node.js](https://nodejs.org) installed.

- **Windows:** double-click `PLAY.bat`
- **Any system:** run `node serve.js`, then open <http://localhost:8080>

The game needs to run through a local server. Opening `index.html` directly will not work.

## Controls

| Key | Action |
|---|---|
| WASD | Walk |
| Shift | Run |
| Space | Jump |
| Mouse | Look |
| Wheel | Zoom |
| F | Lantern on/off |
| C | Cinematic camera |
| P | Photo mode (free camera; Q/E to go down/up) |
| B | Movie bars |
| H | Hide HUD |
| J | Field journal |
| M | Map |
| X | Sit |
| Esc | Pause and graphics settings |

## Graphics settings

- **Low** is for laptops.
- **High** is for normal gaming PCs.
- **Beast** is for strong GPUs (RTX 3070 or better).

You can change the setting from the menu or the pause screen. Your position and discoveries are saved in the browser.

## Put it online (Render)

1. Push this folder to a GitHub repository.
2. On [Render](https://render.com), choose **New → Static Site** and connect the repository.
3. Leave **Build Command** empty and set **Publish Directory** to `.` (the `render.yaml` file already does this).

Everything the game needs is in this folder, including three.js in `lib/`, so it doesn't depend on any outside servers.

## Credits

See [CREDITS.md](CREDITS.md). Some models require attribution, so keep that file and the in-game credits (pause screen).

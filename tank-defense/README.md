# 🛡️ Tank Defense — Protect the Eagle

A classic **Battle City**-style arcade game built with pure **HTML5 Canvas + JavaScript**.
No frameworks, no build step — open `index.html` in a browser and play.

You command a tank inside a walled arena. Your base — **the Eagle** — sits at the
bottom center, guarded by brick walls. Waves of enemy tanks spawn from the top and
try to break through the walls and destroy the Eagle. Stop them, or it's game over.

## 🎮 How to play

| Action         | Key                          |
|----------------|------------------------------|
| Move           | `W A S D` or `↑ ← ↓ →`       |
| Fire           | `Space`                      |
| Pause          | `P`                          |
| Restart        | `R`                          |

- Survive **4 waves** of enemies to win.
- Bricks (`#`) are destructible — enemy shells break them to carve a path to your Eagle.
- Steel (`%`) is indestructible. Water (`~`) blocks tanks *and* bullets.
- Defeat enemies for points: **Basic** 100, **Fast** 200, **Armored** 300.

## 🚀 Run it

Just open `tank-defense/index.html` in any modern browser, or serve the folder:

```bash
# from the repo root
npx serve tank-defense
# then open the printed localhost URL
```

## 📁 Files

- `index.html` — page layout and HUD
- `style.css` — dark arcade theme
- `game.js` — the whole engine: map, tanks, AI, bullets, particles, sound

All visuals are drawn procedurally on the canvas — no image assets needed.
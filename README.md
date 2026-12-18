# 12 Nations

A 3D, mobile-friendly, real-time geopolitical strategy game for the browser, built with Three.js. Twelve fictional superpowers, procedurally generated flags and maps, and an economy where every action has a cost.

This is **build 2**: the playable core (Solo Mode against the computer) plus player accounts and Rivals lobbies on Google Sheets. See `3d_geopolitical_strategy_game_design_prompt.md` for the full brief.

## Run it

The game uses JavaScript modules, so it must be served over HTTP. Opening `index.html` directly from disk will show a blank page.

- **Python:** in this folder run `python -m http.server 8000`, then open http://localhost:8000
- **Node:** `npx serve .`
- **VS Code:** the Live Server extension

To test on a phone, open the same address using your computer's local IP while both are on the same Wi-Fi.

## Publish on GitHub Pages

1. Put this folder in a GitHub repository (Pages is free for public repositories).
2. Settings → Pages → Build and deployment → Deploy from a branch → `main`, folder `/ (root)`.
3. The game appears at `https://<user>.github.io/<repo>/`.

No build step is needed. Three.js is bundled in `js/lib`, so nothing loads from a CDN except the fonts. The `server` folder doesn't need to be uploaded: its script lives in Google Apps Script.

## Accounts and lobbies (Google Sheets)

Without a server the game runs offline: players are guests and only Solo works. To switch on accounts and Rivals lobbies:

1. Create a Google Sheet, open **Extensions > Apps Script**, and paste in `server/Code.gs`.
2. Run the `setup` function once and allow access. It creates the Players, Sessions, Lobbies and LobbyPlayers tabs.
3. **Deploy > New deployment > Web app**, with **Execute as: Me** and **Who has access: Anyone**.
4. Paste the Web app URL (ending in `/exec`) into `apiUrl` in `js/config.js`.

After changing the script, use **Deploy > Manage deployments > Edit > New version** so the URL stays the same.

What the server does:

- Registration with first name, last name, date of birth, email, password and nickname (editable later in Profile).
- Passwords are stored only as salted, peppered, iterated HMAC-SHA256 hashes. Nobody can read them, including the Sheet's owner.
- Three wrong passwords in a row lock the account and email a 6-digit code (valid 15 minutes, 5 tries). The code opens a one-time page to set a new password, which unlocks the account and signs out other devices. "Forgot password?" uses the same code. The brief's "view current password for 15 seconds" option is left out on purpose, because it would need readable passwords.
- Rivals lobbies: 6-character invitation codes, 2 to 12 players, one nation per player, and the brief's rule that the host can start early only if every joined player approves.
- Limits: a Gmail account can email 100 recipients a day from scripts, so at most 100 codes a day.

## How to play

| Do this | Finger | Mouse / keyboard |
| --- | --- | --- |
| Select a unit or building | Tap it | Click it (Shift+click to add) |
| Select all of one type nearby | Double-tap | Double-click |
| Move | Tap the ground | Click or right-click the ground |
| Attack | Tap an enemy | Click or right-click an enemy |
| Pan the map | Drag with one finger | Drag, or WASD / arrow keys |
| Zoom and rotate | Pinch and twist | Scroll; right-drag to rotate |
| 360° camera | Tap a camera icon | Click a camera icon; drag to orbit; Esc to exit |

- **Builder:** builds everything. Select it, pick a building, tap inside your territory. Select a builder and tap a damaged building to repair it.
- **Production:** select a base, factory, shipyard or airbase and queue units. Tap the map while a building is selected to set its rally point.
- **Economy:** treasury, water, food, oil and minerals rise and fall every second. Power plants burn oil. Units cost upkeep, and every shot and launch costs money. Shortages crash morale and output. Sell surpluses or buy shortfalls on the world market (Nation panel).
- **Society:** hospitals, universities, stadiums and transit hubs raise health, education, entertainment and logistics. These speed up building, improve accuracy and keep stability (and taxes) up.
- **Fog of war and Target Map:** you only see what your units see. Drones and scouts reveal what they fly over, and discovered enemy buildings stay on the Target Map. Secret missile bases only show up when a scout flies right over them.
- **Air defence network:** radars and AEW&C planes detect aircraft and missiles far beyond eyesight. SAM and ABM batteries can only fire at what your network detects.
- **Aircraft** have fuel. They return to an airbase, a carrier or the Capitol's airstrip to refuel, and tankers refuel them in flight.
- **Battle planner:** turn on Plan mode, then give orders. Each order becomes a numbered step with an optional delay. Press **Command** to launch the whole operation, then use **Hotspots** to watch and reinforce.
- **Win** by destroying the enemy Capitol. You can surrender from the menu.

### Power modes

- **Equal Mode:** identical resources, mirrored land, the same five buildings and five units for everyone.
- **Real Mode:** each nation's economy, resources, population, society and military strengths are based on its real-world counterpart. Strong domains get tougher, cheaper units with more detailed models; weak ones the reverse. Starting units are a Builder plus four signature units.

## Project layout

```
index.html            entry page
css/style.css         interface styles
js/main.js            renderer, scene and app flow
js/config.js          backend URL (empty = offline)
js/data/              nations, units, buildings, resources (all game numbers live here)
js/game/world.js      procedural terrain, territories and path-finding
js/game/match.js      simulation: economy, combat, sensors, projectiles
js/game/ai.js         Solo Mode opponent
js/game/camera.js     strategy camera and 360° follow camera
js/game/planner.js    battle planner
js/game/input.js      taps, clicks, selection and orders
js/game/models.js     procedural 3D models
js/ui/                menus and HUD
js/net/api.js         client for the Apps Script server
server/Code.gs        the Apps Script server: accounts and lobbies (paste into Apps Script)
js/lib/               three.js r187 (MIT)
```

To rebalance the game, edit the numbers in `js/data/`.

## Next steps

1. **Rivals multiplayer (2 to 12 players):** lobbies work now, but live battles need a realtime channel. Apps Script is too slow for that (about a second per call), so this step needs a realtime service such as Firebase.
2. **Roadmap:** in-app purchases, referrals, diplomacy and alliances, tactical chat that rivals can intercept or jam.

### Suggested additions to the brief

- **Cyber command:** hack enemy radars to blind them for a while, or disrupt their power grid.
- **Space:** reconnaissance satellites that periodically reveal a strip of the map, and anti-satellite weapons to shoot them down.
- **Electronic warfare:** jammer aircraft and ground units that shrink enemy radar and SAM ranges.
- **Hypersonic missiles:** very fast and hard to intercept, very expensive.
- **Special forces and intelligence:** sabotage, and spies that reveal enemy production queues.
- **Supply lines:** units far from friendly territory slowly lose fuel and ammunition unless supply ships or airlifters keep up.

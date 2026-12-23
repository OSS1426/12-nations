# 12 Nations

A 3D, mobile-friendly, real-time geopolitical strategy game for the browser, built with Three.js. Twelve fictional superpowers, procedurally generated flags and maps, and an economy where every action has a cost.

This is **build 7**: Solo Mode against the computer (Easy, Normal or Hard) for signed-in players, a Tutorial, accounts and lobbies on Google Sheets, and live Rivals battles for 2 to 12 players. Leaderboards under Solo and Rivals show the fastest wins and the fewest units lost (top 12, the 12 nations, and the rivals you have played). The interface speaks English, Arabic, Hebrew and Thai. Players keep 3 saved battles on the game server and can load them on any device. Every unit, building and rocket is a detailed 3D model made by the game itself, with working turrets, silo doors and launch rails, smoke, fire and wrecks. Graphics have four quality levels (Low, Medium, High, Ultra) plus Auto. It has music and sound effects, an opening cinematic (`media/12-nations-intro.mp4` is the same intro as a video), and the back button behaves like an app's: it never leaves the game without asking. See `3d_geopolitical_strategy_game_design_prompt.md` for the full brief.

It runs in Chrome, Edge, Firefox, Safari (Mac, iPhone and iPad) and Samsung Internet. On iPhone, Safari has no full screen for web pages: add the game to the Home Screen (Share > Add to Home Screen) and it opens full screen.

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
2. Run the `setup` function once and allow access. It creates the Players, Sessions, Lobbies and LobbyPlayers tabs. The Saves (saved battles), Scores (leaderboard wins) and Matches (who played whom in Rivals) tabs are added by themselves when first needed.
3. **Deploy > New deployment > Web app**, with **Execute as: Me** and **Who has access: Anyone**.
4. Paste the Web app URL (ending in `/exec`) into `apiUrl` in `js/config.js`.

After changing the script, use **Deploy > Manage deployments > Edit > New version** so the URL stays the same. **Build 7 did not change `server/Code.gs`**; the last change was in build 6 (leaderboards: the Scores and Matches tabs). If your script is older than that, paste the new file over the old one and publish a new version this way. Existing tabs are kept; a missing column or tab is added by itself.

What the server does:

- Registration with first name, last name, date of birth, email, password and nickname (editable later in Profile).
- Passwords are stored only as salted, peppered, iterated HMAC-SHA256 hashes. Nobody can read them, including the Sheet's owner.
- Three wrong passwords in a row lock the account and email a 6-digit code (valid 15 minutes, 5 tries). The code opens a one-time page to set a new password, which unlocks the account and signs out other devices. "Forgot password?" uses the same code. The brief's "view current password for 15 seconds" option is left out on purpose, because it would need readable passwords.
- Rivals lobbies: 6-character invitation codes, 2 to 12 players, one nation per player, and the brief's rule that the host can start early only if every joined player approves.
- Saved battles: 3 slots per player in the Saves tab, compressed, so a battle saved on a phone loads on a computer. The player's language is kept in the Players tab.
- Leaderboards: each win (Solo or Rivals) is a row in the Scores tab with its time and units lost. A Rivals win counts once per match, and only for a player who was in that match. Boards are cached for a minute; nobody's email or player id is ever sent to other players.
- Limits: a Gmail account can email 100 recipients a day from scripts, so at most 100 codes a day.

### How live Rivals battles work

- When the host starts a lobby, every player gets a seat and a signed match token. The host's browser runs the battle; the other players send their orders to it and receive what their nation can see several times a second.
- Players first talk through a relay in the Apps Script (Google's script cache, no Sheet writes), then switch to a direct browser-to-browser link (WebRTC) when their networks allow it, which is much faster. The battle keeps running on the relay if a direct link isn't possible.
- The host should keep the battle tab open (a background tab keeps the battle running). If the host leaves, the battle ends for everyone. Other players who drop out can rejoin from the Rivals screen within 6 hours.

## How to play

| Do this | Finger | Mouse / keyboard |
| --- | --- | --- |
| Select a unit or building | Tap it | Click it (Shift+click to add) |
| Select all of one type nearby | Double-tap | Double-click |
| Move | Tap the ground | Click or right-click the ground |
| Attack | Tap an enemy | Click or right-click an enemy |
| Pan the map | Drag with one finger | Drag, or WASD / arrow keys |
| Zoom and rotate | Pinch and twist | Scroll; right-drag to rotate |
| Select every unit of a kind | Double-tap, or **All** | Double-click, or **All** |
| Attack a spot (fight on the way) | **Attack**, then tap the ground | **Attack**, then click the ground |
| Patrol between two points | **Patrol**, then tap the end point | **Patrol**, then click the end point |
| 360° camera | The camera button in the corner, with something selected | Same; drag to orbit; Esc to exit |

The start menu has **CONTINUE** (when a battle is waiting), **PLAY**, **LOAD GAME**, **TUTORIAL**, **PROFILE** (or **SIGN IN** and **CREATE ACCOUNT**), **WATCH INTRO** and **EXIT**. Playing needs an account; the Tutorial is open to everyone. New players can start the **Tutorial**: 13 short steps in a real match against a computer that holds back until training ends.

**Language:** the globe button on the start menu, or Profile > Language: English, العربية (Arabic), עברית (Hebrew) or ไทย (Thai). Arabic and Hebrew read right to left. Signed-in players keep their language on every device.

Buttons are icons with short labels. Hover (or press and hold on a phone) to read the full description. On phones the game runs full screen in landscape and the controls scale to the screen.

- **Attack with everything selected:** select several units and attack. When they can attack in more than one way (guns, missiles, a nuclear strike) you pick the weapon, or **Auto** for each unit's best. Submarines and missile launchers fire their missiles at targets their guns can't reach.
- **Salvos:** Tomahawks (carrier), HPM (secret missile base), ballistic missiles and the nuclear submarine fire several at once. Set how many with − and +, tap one or more targets, then **Fire N**.
- **Full Attack** (left rail): every unit and facility that can reach the spot you tap attacks it with its basic weapon, keeping to about three quarters of your money. Nuclear and hydrogen bombs are never part of it.
- **Recall air** (left rail, or **Base** on selected aircraft): aircraft fly to the nearest airbase or carrier with room and stay parked to save fuel. If that base or carrier drops to 20% health, its aircraft scramble.
- **Nuclear weapons** need enriched uranium (U-235) from a **Uranium mine** and an **Enrichment plant**, cost far more, and each launcher can fire one every 30 minutes. A blast leaves a crater with rubble and a radioactive zone for 10 seconds.
- **Hydrogen bomb** (stealth bomber, nuclear nations): $22,000, twice a nuclear missile's blast with several shockwaves. The bomber has to fly over the target.
- **Sea mines:** a corvette lays a mine every half ship-width ($200 each) along a course you draw on the sea, with curves. Only you see your mines (faint red flashes), and the corvette replaces any that go off. A **Minesweeper (MSS)** finds and clears enemy mines for $400 each.
- **Gas:** each map has 2 gas fields at sea per player, shown by bubbles that aircraft and ships find. A supply ship builds a rig on a field, and up to 3 gas carriers ship the gas to your shipyard for $5,000 a load.
- **Drone boats** (shipyard): like armed drones, at sea.
- **Capitols:** build up to 3, at least 90 apart. If one falls the government moves to another. When the last one falls you choose to surrender or fight on to your last unit; a builder can raise a new capitol meanwhile.
- **Demolish:** any building but a capitol. Its rubble stays until a builder clears it, which returns 70% of what it cost.
- **Hack** (university): answer a question about a rival's forces right now. A correct answer shuts their power plants and blinds their air defence for 1 minute.
- **Units and buildings:** the top bar counts both. Homes set the unit limit: the Capitol houses 150 units, each **House** 25 and each **Residential complex** 100, up to 500; at most 50 buildings. Losing homes frustrates people, which lowers stability and slows unit production.
- **Saving:** Solo battles save every 30 seconds on the device, when the page is hidden and when you leave; after a refresh the battle continues, and **CONTINUE** on the start menu picks it up. **Save game** in the battle menu keeps up to 3 battles in your account, which **LOAD GAME** opens on any device.
- **Back button:** the phone's back button (or the browser's) steps back like an app: it closes a panel or clears the selection, and in battle asks **Exit the battle?** (keep playing, main menu, or exit the game). On the start menu it asks **Exit 12 Nations?**.
- **Auto sign-out:** after 2 hours without activity, but never during a battle.

- **Builder:** builds everything. Select it, pick a building, tap inside your territory. Place more buildings to queue them; the builder works through the list, and × on a job cancels it with a refund. Idle builders repair the nearest damaged building by themselves.
- **Production:** select a base, factory, shipyard or airbase and queue units. × cancels a queued unit (full refund if it hasn't started). Tap the map while a building is selected to set its rally point.
- **Research:** universities research weapon upgrades (advanced munitions, precision guidance, composite armour) and hospitals research faster healing (military medicine) and repairs (rapid repair). Each level costs more.
- **Economy:** treasury, water, food, oil and minerals rise and fall every second. Power plants burn oil. Units cost upkeep, and every shot and launch costs money. Shortages crash morale and output. Sell surpluses or buy shortfalls on the world market (Nation panel).
- **Society:** hospitals, universities, stadiums and transit hubs raise health, education, entertainment and logistics. These speed up building, improve accuracy and keep stability (and taxes) up.
- **Fog of war and Target Map:** you only see what your units see. Drones and scouts reveal what they fly over, and discovered enemy buildings stay on the Target Map. Secret missile bases only show up when a scout flies right over them.
- **Air defence network:** radars and AEW&C planes detect aircraft and missiles far beyond eyesight. SAM and ABM batteries can only fire at what your network detects.
- **Aircraft** have fuel. They return to an airbase, a carrier or the Capitol's airstrip to refuel, and tankers refuel them in flight.
- **Battle planner:** turn on Plan mode, then give orders. Each order becomes a numbered step with an optional delay. Press **Command** to launch the whole operation, then use **Hotspots** to watch and reinforce.
- **Win** by destroying the enemy Capitols, then any units they fight on with. You can surrender from the menu. Your win goes on the leaderboard with its time and the units you lost.
- **Camouflage towers ($5,000 each):** build 3 to 8 within 60 of each other. Everything of yours inside the shape they make (up to 10 buildings, plus units) disappears from enemy eyes, radar and the Target Map; enemy eyes right next to it still see. The field needs electricity; in a blackout a tower's backup generator (30 oil) keeps it up for 45 seconds, and starts by itself when it is ready.
- **Sea mines:** select a corvette, press Lay sea mines, tap a start point and an end point on the sea, drag any of the 5 points between them to bend the line (or tap a point, then its new spot), then press Apply.
- **Graphics:** the battle menu (☰) and the start screen have a Graphics setting. Auto picks Medium on phones and High on computers, and steps down by itself if a battle runs slowly. High adds anti-aliasing, glowing fire and lights, colour grading and the cloud layer; Ultra adds soft contact shadows and sharper shadows. Models show their full detail up close and a lighter version far away; the higher the level, the farther the full detail reaches. On High and Ultra, big explosions and launches light up what is around them.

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
js/game/models.js     hands out the 3D models: units, buildings, rockets, rubble, scaffolding
js/game/models/       the models themselves: land, sea, air, buildings, rockets, debris
                      (kit.js shapes, palette.js colours, surface.js materials, fleet.js drawing)
js/game/decor.js      trees and rocks
js/ui/                menus and HUD
js/game/scene.js      sky, clouds, light, shadows and tone mapping
js/game/gfx.js        graphics quality levels and the effect chain (bloom, ambient occlusion, grading)
js/game/scores.js     leaderboards: wins recorded and boards fetched
js/game/effects.js    explosions, launches, smoke trails, wrecks and fires
js/game/particles.js  the particle, debris and flash-light systems behind them
js/game/tutorial.js   in-game tutorial
js/game/intro.js      opening cinematic
js/game/save.js       Solo checkpoints on the device (save, refresh, continue)
js/game/slots.js      the 3 saved battles in the player's account
js/i18n.js            interface languages
js/lang/              Arabic, Hebrew and Thai text
js/compat.js          small fill-ins for older Safari and Samsung Internet
js/audio/sound.js     music and sound effects, made in the browser (no audio files)
js/net/api.js         client for the Apps Script server
js/net/link.js        Rivals connection: Apps Script relay and direct WebRTC link
js/net/sync.js        Rivals battle sync between host and players
server/Code.gs        the Apps Script server: accounts, lobbies and the battle relay (paste into Apps Script)
media/                the intro as a video and the app icons
manifest.json         full-screen landscape web app settings
js/lib/               three.js r187 with its post-processing add-ons (MIT), and ES Module Shims (MIT) for older Safari
```

To rebalance the game, edit the numbers in `js/data/`. To change a translation, edit `js/lang/<code>.js`: each line is the English text and its translation.

## Next steps

1. **Roadmap:** in-app purchases, referrals, diplomacy and alliances, tactical chat that rivals can intercept or jam.
2. **Graphics beyond this:** the next step would be 3D models sculpted and textured by an artist in a tool such as Blender and loaded as glTF files; the engine already supports them, at the cost of a longer first download. Moving to Unity would mean rebuilding the whole game in C#, with much larger downloads on phones.
3. **Bigger Rivals battles:** if many players on strict networks can't make the direct link, a hosted realtime service (such as Firebase) would carry battles faster than the Apps Script relay.

### Suggested additions to the brief

- **Cyber command:** more hacks, such as stealing a rival's research or faking radar contacts.
- **Space:** reconnaissance satellites that periodically reveal a strip of the map, and anti-satellite weapons to shoot them down.
- **Electronic warfare:** jammer aircraft and ground units that shrink enemy radar and SAM ranges.
- **Special forces and intelligence:** sabotage, and spies that reveal enemy production queues.
- **Supply lines:** units far from friendly territory slowly lose fuel and ammunition unless supply ships or airlifters keep up.

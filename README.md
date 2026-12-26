# 12 Nations

A 3D, mobile-friendly, real-time geopolitical strategy game for the browser, built with Three.js. Twelve fictional superpowers, procedurally generated flags and maps, and an economy where every action has a cost.

Developer: **Omar Sharkia**.

This is **build 12**: Solo Mode against the computer (Easy, Normal or Hard) for signed-in players, a Tutorial, accounts and lobbies on Google Sheets, and live Rivals battles for 2 to 12 players, where the host can give any seat to the computer. Leaderboards under Solo and Rivals show the fastest wins and the fewest units lost (top 12, the 12 nations, and the rivals you have played). Rivals have a chat that translates every message into the language of the reader, alliances with a secret chat, and voice: one group room and private calls. The Tutorial has lessons, a drill for every unit and building, and a field guide. Every battle has its own randomly drawn land, from island chains to one shared continent without a sea, with seasons, weather, terrain that breaks under missiles, tsunamis, and one super weapon per nation. The interface speaks English, Arabic, Hebrew and Thai. Players keep 5 saved battles on the game server, plus an auto save every 5 minutes, and can load them on any device. Rivals matches are saved the same way: the same group can stop and carry on another day. Every unit, building and rocket is a detailed 3D model made by the game itself, with working turrets, silo doors and launch rails, smoke, fire and wrecks. Graphics have four quality levels (Low, Medium, High, Ultra) plus Auto. It has music and sound effects, an opening cinematic (`media/12-nations-intro.mp4` is the same intro as a video), and the back button behaves like an app's: it never leaves the game without asking. See `3d_geopolitical_strategy_game_design_prompt.md` for the full brief.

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

After changing the script, use **Deploy > Manage deployments > Edit > New version** so the URL stays the same. The script last changed in **build 12** (computer players, the `log` and `Feedback` tabs, 5 saved battles). If yours is older, paste the new file over the old one, run `setup` once and publish a new version this way. Existing tabs are kept; a missing column or tab is added by itself.

What the server does:

- Registration with first name, last name, date of birth, email, password and nickname (editable later in Profile).
- Passwords are stored only as salted, peppered, iterated HMAC-SHA256 hashes. Nobody can read them, including the Sheet's owner.
- Three wrong passwords in a row lock the account and email a 6-digit code (valid 15 minutes, 5 tries). The code opens a one-time page to set a new password, which unlocks the account and signs out other devices. "Forgot password?" uses the same code. The brief's "view current password for 15 seconds" option is left out on purpose, because it would need readable passwords.
- Rivals lobbies: 6-character invitation codes, 2 to 12 players, one nation per player, and the brief's rule that the host can start early only if every joined player approves.
- The `log` tab: one row per player per day (in the Sheet's time zone) with the times they signed in and out, games played, wins, losses, time spent and the best winning time. Time counts while the game is open and used, or a battle runs. A player who only closes the page stays signed in, so no sign-out is noted for them. Tutorial drills are not games.
- Feedback: **SEND FEEDBACK** on the start menu writes the message into the `Feedback` tab and emails it to the owner of the Sheet (or to `FEEDBACK_EMAIL` at the top of `Code.gs`). Replying to that email answers the player. At most 10 messages per player in 6 hours.
- Saved battles: 5 slots per player in the Saves tab, compressed, so a battle saved on a phone loads on a computer. The player's language is kept in the Players tab.
- Leaderboards: each win (Solo or Rivals) is a row in the Scores tab with its time and units lost. A Rivals win counts once per match, and only for a player who was in that match. Boards are cached for a minute; nobody's email or player id is ever sent to other players.
- Chat in Rivals: messages go through the script, which translates each one into the language of the reader's profile with Google's own translation (LanguageApp) and remembers translations it has already made. The script may ask for permission the first time after the update: run `setup` once and allow it. A secret message is only ever handed to the ally it was written for. Messages are kept for the length of the match only.
- Limits: a free Google account can translate about 5,000 texts a day; after that messages arrive in their original language. A Gmail account can email 100 recipients a day from scripts, so at most 100 codes a day.

### How live Rivals battles work

- When the host starts a lobby, every player gets a seat and a signed match token. The host's browser runs the battle; the other players send their orders to it and receive what their nation can see several times a second.
- Computer players think in the host's browser, by the rules of the Solo levels. They are saved with the match, make no alliances, and a match with only computers as opponents does not enter the leaderboards.
- Voice goes straight from browser to browser (WebRTC audio) and never through the script or the Sheet. Networks that block direct connections, such as some offices and mobile operators, cannot use it; a TURN server can be added as `iceServers` in `js/config.js` to fix that. The microphone needs an `https` page, which GitHub Pages is.
- Players first talk through a relay in the Apps Script (Google's script cache, no Sheet writes), then switch to a direct browser-to-browser link (WebRTC) when their networks allow it, which is much faster. The battle keeps running on the relay if a direct link isn't possible.
- The host should keep the battle tab open (a background tab keeps the battle running). If the host drops out, everyone waits for them and the battle goes on from where it was. Other players who drop out can rejoin from the Rivals screen within 6 hours.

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

The start menu has **CONTINUE** (when a battle is waiting), **PLAY**, **LOAD GAME**, **TUTORIAL**, **PROFILE** (or **SIGN IN** and **CREATE ACCOUNT**), **WATCH INTRO** and **EXIT**. Playing needs an account; the Tutorial is open to everyone. **TUTORIAL** opens the training and field guide: five lessons (first steps, economy, air and missile defence, planning an attack, money from the sea), a hands-on drill for each of the 25 units and 23 buildings, a page for each with a turning 3D model, advice, what it beats and what beats it, and **How to play**. In battle the same guide is in the menu (☰ > Field guide) and behind the book button of whatever is selected.

**Language:** the globe button on the start menu, or Profile > Language: English, العربية (Arabic), עברית (Hebrew) or ไทย (Thai). Arabic and Hebrew read right to left. Signed-in players keep their language on every device.

Buttons are icons with short labels. Hover (or press and hold on a phone) to read the full description. On phones the game runs full screen in landscape and the controls scale to the screen.

- **Attack with everything selected:** select several units and attack. When they can attack in more than one way (guns, missiles, a nuclear strike) you pick the weapon, or **Auto** for each unit's best. Submarines and missile launchers fire their missiles at targets their guns can't reach.
- **Salvos:** Tomahawks (carrier), HPM (secret missile base), ballistic missiles and the nuclear submarine fire several at once. Set how many with − and +, tap one or more targets, then **Fire N**.
- **Full Attack** (left rail): every unit and facility that can reach the spot you tap attacks it with its basic weapon, keeping to about three quarters of your money. Nuclear and hydrogen bombs are never part of it.
- **Recall air** (left rail, or **Base** on selected aircraft): aircraft fly to the nearest airbase or carrier with room and stay parked to save fuel. If that base or carrier drops to 20% health, its aircraft scramble.
- **Deploy air** (left rail, shown while aircraft are parked; or **Deploy** on the airbase, the carrier or the selected aircraft): parked aircraft take off again and stay selected, so the next tap sends them on their way.
- **Select** (left rail, or Q): picks units of different kinds for one group. Tap units, drag a box around them or add whole kinds from the list, then **Done**. Two fingers still move the map.
- **Medics and supply ships** repair everything in a circle of 32 and 72 m by themselves, and go to damaged units nearby when they have no orders.
- **Nuclear weapons** need enriched uranium (U-235) from a **Uranium mine** and an **Enrichment plant**, cost far more, and each launcher can fire one every 30 minutes. It takes **3 ABMs launched together** to stop a nuclear missile: the first two open its shield, only the third destroys it. A blast leaves a crater with rubble and a radioactive zone for 10 seconds.
- **Atomic bomb** (stealth bomber, nuclear nations): $18,500, stronger than a nuclear missile and weaker than the hydrogen bomb.
- **Hydrogen bomb** (stealth bomber, nuclear nations): $22,000, twice a nuclear missile's blast with several shockwaves. The bomber has to fly over the target; it drops the bomb from high up on a parachute and gets away at full speed.
- **Clearing the area:** as soon as a nuclear weapon or a super weapon is on its way, units and ships of both sides leave the danger area as fast as they can and return when it is safe. Your own orders come first.
- **Sea mines:** a corvette lays a mine every half ship-width ($200 each) along a course you draw on the sea, with curves. Only you see your mines (faint red flashes), and the corvette replaces any that go off. A **Minesweeper (MSS)** finds and clears enemy mines for $400 each.
- **Gas:** each map has 2 gas fields at sea per player, shown by bubbles that aircraft and ships find. A supply ship builds a rig on a field, and up to 3 gas carriers ship the gas to your shipyard for $5,000 a load.
- **Drone boats** (shipyard): like armed drones, at sea.
- **Capitols:** build up to 3, at least 90 apart. If one falls the government moves to another. When the last one falls you choose to surrender or fight on to your last unit; a builder can raise a new capitol meanwhile.
- **Demolish:** any building but a capitol. Its rubble stays until a builder clears it, which returns 70% of what it cost.
- **Hack** (university, $2,000, once every 15 minutes for the whole nation): answer a question about a rival's forces right now. A correct answer shuts their power plants and blinds their air defence for 1 minute.
- **Reloads:** each launcher needs 3 minutes for its next ballistic missile, 5 for hypersonic missiles, 10 for a MIRV and 30 for a nuclear missile.
- **Nuclear submarine:** torpedoes with twice the power of the small submarine's, 2 Tomahawks, 6 ballistic missiles and one nuclear missile.
- **Population and buildings:** the top bar counts both. Every unit counts as population: soldiers, vehicles, ships and aircraft. The Capitol has homes for 60, each **House** 10 and each **Residential complex** 40, up to 200; at most 70 buildings. Losing homes frustrates people, which lowers stability and slows unit production.
- **The land:** every battle draws its own: lands across the sea, island chains, one great continent, an inland sea, two lands along a strait, or one shared land with no sea at all. Maps are 960 to 1,440 m wide, more players get more room (build 9: 640 m). The Tutorial keeps the old map.
- **Seasons and weather:** each season arrives with its own weather, followed by 10 calm minutes, and changes the harvest. Rain, thunderstorms, heat waves, snow, blizzards and fog change speed, sight, food, water and fuel; nations used to a climate feel half of it. Tap the weather in the top bar to see its effect and what comes next. A forecast is shown 25 seconds ahead.
- **Terrain damage:** every weapon marks land and sea by its power: missiles and bombs dig craters, raise columns of water and rings of waves, wear mountains down step by step until they are flat, and push the beach back. Buildings whose ground slides into the sea are lost.
- **Tsunami:** heavy missiles that hit the sea in one area add up; enough of them, or one nuclear missile, raise a wave that floods low land, wrecks what stands on the beach, and lifts, turns and carries ships away. Everyone in its way gets a warning with a countdown.
- **Super weapons** (the target with the bolt on the left rail): one per nation, once in a match, for 5,000 each of water, food, oil and minerals. The button fills up, then glows light blue and a pop-up tells you. Choose an opponent, tap the target, press Fire. A capitol at full strength survives it with a quarter of its strength.
- **Building sites:** the ground under a building is levelled. Slopes too steep to level are refused.
- **Ships** plan a route through open water, steer round land and round each other, and each gets its own berth at the end. A spot on land sends them to the nearest water.
- **Meeting a rival:** when you find another player's land, their name appears over it and on the Target Map.
- **Spectating:** if your nation falls while others fight on, you keep watching with the whole map in view. You can still write to everyone, but not in secret.
- **Chat (Rivals, left rail):** write in your own language; everyone reads it in the language of their profile and can open the original. There are quick phrases for busy moments.
- **Voice (Rivals, the microphone on the left rail):** a green microphone means you are heard, a red crossed one means you are not. The first press opens the **Voice** tab of the chat, where one tap joins the group room; after that the button on the rail switches your microphone on and off. **Private voice call** rings another player, who has to accept; during it the group is on hold. The microphone opens only after a tap of yours, and closes when you leave.
- **Computer players in Rivals:** the host creates the lobby with the number of players, then ticks **AI** beside each open seat the computer should play. It picks a random free nation, and the host sets its level. Clear the tick to open the seat again.
- **Alliances (Rivals, the handshake on the left rail):** choose a player, then the kind of alliance: *take down one opponent together* (ends by itself when that nation falls), *a team of two* (until one of you breaks it; the last two standing win together), or *pay for protection* with resources or units picked one by one. The other player accepts, sends a counter offer or rejects. One ally at a time, and at least three nations must still be in the battle. Allies share what they see, cannot attack each other, cover each other with air defence and get a **secret chat**. Either side can break an alliance at any time (a paid protector is bound for the first 5 minutes); a truce of 15 seconds follows. Two players who take down an opponent side by side are asked if they want to team up.
- **Saving:** Solo battles save every 30 seconds on the device and every 5 minutes in your account, when the page is hidden and when you leave; after a refresh the battle continues, and **CONTINUE** on the start menu picks it up. **Save game** in the battle menu keeps up to 5 battles in your account, which **LOAD GAME** opens on any device.
- **Rivals saves:** the host's browser saves the match every 15 seconds on the device and every 5 minutes online. If the host refreshes or loses the connection, everyone waits and the battle goes on from where it was. **Save and finish later** in the host's battle menu stops the match for the whole group: it stays under **Saved matches** on the Rivals screen for 30 days and continues when the host presses **RESUME** and the others follow.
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

### Super weapons

| Nation | Weapon | What it does |
| --- | --- | --- |
| Aquila Federation | Rods of God | Six tungsten rods from a satellite, each onto the best target left |
| Palm Sands Kingdom | Sunfire Ray | A ray of gathered sunlight that you steer for 5 seconds |
| Boreal Dominion | Absolute Zero | Freezes everything in the circle for 20 seconds, then the ice shatters |
| Celestial Union | Dragon Swarm | Two hundred attack drones that fly as one glowing dragon |
| Lotus Republic | Monsoon Fury | A giant tornado inside a wall of lightning |
| Morning Calm Republic | Blackout Pulse | Vehicles, ships and defences dead for 30 seconds, no electricity for a minute |
| Gallic Concord | Resonance | Six sound waves that shake buildings to pieces |
| Sakura Isles | Blossom Storm | Nano-petals that take machines apart and bring the minerals home |
| Albion Crown | Excalibur | A 150 m sword of light that cuts a burning trench |
| Crescent Straits | Moonfall | An asteroid; at sea it raises the biggest tsunami |
| Rhine Confederacy | Earthshaker | An earthquake with three cracks that swallow what stands on them |
| Laurel Peninsula | Vulcan's Wake | A volcano that grows, throws rocks and stays on the map |

Texts, radius and timing are in `js/data/supers.js`, the damage in `js/game/supers.js`.

### Solo levels

The computer plays by your rules, prices and limits at every level. What changes is how well it thinks. It also earns and hits 8% less than you (`AI_HAND` in `js/game/match.js`), and its aggression builds up: small raids at first, bigger and more frequent attacks later, nuclear missiles and the super weapon last. `calm` and `full` in `js/game/ai.js` set when it wakes up and when it reaches full strength.

| Level | How it plays |
| --- | --- |
| Easy | One attack at a time by land or air, grows slowly, a second capitol only late |
| Normal | Land, sea, air and landings, two operations at once; builds what beats your army, rebuilds what it loses, pulls beaten units back to repair, second capitol from about 8 minutes |
| Hard | A war economy and up to three capitols, layered air and missile defence, up to four operations at once with a second group from the side, missile volleys, nuclear weapons, landings and paratroopers. It remembers which kind of attack worked. Hit hard, it strikes back while it rebuilds, and it gives up only when it can no longer build or fight |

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
js/game/mapgen.js     the random lands: layouts, coasts, mountains
js/game/ground.js     craters, crumbling mountains, sliding beaches
js/game/weather.js    seasons and weather: the plan and its effects
js/game/skyfx.js      rain and snow around the camera
js/game/tsunami.js    tsunamis: waves, floods, warnings
js/game/supers.js     super weapons: rules and damage (texts in js/data/supers.js)
js/game/superfx.js    super weapons: how they look
js/game/match.js      simulation: economy, combat, sensors, projectiles
js/game/ai.js         Solo Mode opponent: economy, building, army, defence and the levels
js/game/ai-war.js     its operations: land, sea, air, landings, missiles
js/game/evac.js       units and ships clear the area before a nuclear or super weapon
js/game/swell.js      waves from explosions and tsunamis, and how ships ride them
js/game/naval.js      sea routes and ship steering
js/game/camera.js     strategy camera and 360° follow camera
js/game/planner.js    battle planner
js/game/input.js      taps, clicks, selection and orders
js/game/models.js     hands out the 3D models: units, buildings, rockets, rubble, scaffolding
js/game/models/       the models themselves: land, sea, air, buildings, rockets, debris
                      (kit.js shapes, palette.js colours, surface.js materials, fleet.js drawing)
js/game/decor.js      trees and rocks
js/ui/                menus, HUD, field guide, chat and alliance panels
js/game/scene.js      sky, clouds, light, shadows and tone mapping
js/game/gfx.js        graphics quality levels and the effect chain (bloom, ambient occlusion, grading)
js/game/scores.js     leaderboards: wins recorded and boards fetched
js/game/effects.js    explosions, launches, smoke trails, wrecks and fires
js/game/particles.js  the particle, debris and flash-light systems behind them
js/game/tutorial.js   in-game tutorial
js/game/drills.js     the lessons and the drills for every unit and building
js/game/diplomacy.js  alliances: offers, payments, truces
js/data/guide.js      texts of the field guide
js/game/intro.js      opening cinematic
js/game/save.js       Solo checkpoints on the device (save, refresh, continue)
js/game/slots.js      the 5 saved battles in the player's account
js/i18n.js            interface languages
js/lang/              Arabic, Hebrew and Thai text
js/compat.js          small fill-ins for older Safari and Samsung Internet
js/audio/sound.js     music and sound effects, made in the browser (no audio files)
js/net/api.js         client for the Apps Script server
js/net/link.js        Rivals connection: Apps Script relay and direct WebRTC link
js/net/sync.js        Rivals battle sync between host and players
js/net/chat.js        Rivals chat
js/net/voice.js       Rivals voice: the group room and private calls
js/net/diary.js       time and results of the day for the log tab
server/Code.gs        the Apps Script server: accounts, lobbies and the battle relay (paste into Apps Script)
media/                the intro as a video and the app icons
manifest.json         full-screen landscape web app settings
js/lib/               three.js r187 with its post-processing add-ons (MIT), and ES Module Shims (MIT) for older Safari
```

To rebalance the game, edit the numbers in `js/data/`. To change a translation, edit `js/lang/<code>.js`: each line is the English text and its translation.

## Next steps

1. **Roadmap:** in-app purchases, referrals, tactical chat that rivals can intercept or jam.
2. **Graphics beyond this:** the next step would be 3D models sculpted and textured by an artist in a tool such as Blender and loaded as glTF files; the engine already supports them, at the cost of a longer first download. Moving to Unity would mean rebuilding the whole game in C#, with much larger downloads on phones.
3. **Bigger Rivals battles:** if many players on strict networks can't make the direct link, a hosted realtime service (such as Firebase) would carry battles faster than the Apps Script relay.

### Suggested additions to the brief

- **Cyber command:** more hacks, such as stealing a rival's research or faking radar contacts.
- **Space:** reconnaissance satellites that periodically reveal a strip of the map, and anti-satellite weapons to shoot them down.
- **Electronic warfare:** jammer aircraft and ground units that shrink enemy radar and SAM ranges.
- **Special forces and intelligence:** sabotage, and spies that reveal enemy production queues.
- **Supply lines:** units far from friendly territory slowly lose fuel and ammunition unless supply ships or airlifters keep up.

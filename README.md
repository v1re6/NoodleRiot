# Noodle Riot

A chaotic physics brawler for 2–4 stick figures with springy noodle limbs. Punch, kick and throw each other around five hazardous stages, grab weapons that parachute in, and be the last one standing. Play on one keyboard, with gamepads, against bots, or online with friends, hosted from your own PC.

Everything is drawn in code (no image or sound files) and all of it is original.

---

## Play locally (no install)

Open **`public/index.html`** in Chrome, Edge or Firefox, choose **Local brawl**, and have each player press their attack key to join. Empty slots can be filled with bots (Easy / Normal / Hard), so a single player can fight the computer.

| Player | Move / jump / down | Attack | Grab / throw |
|---|---|---|---|
| WASD | `W A S D` | `F` (or left mouse) | `G` (or right mouse) |
| Arrows | `↑ ← ↓ →` | `.` | `/` |
| IJKL | `I J K L` | `O` | `P` |
| Numpad | `8 4 5 6` | `7` | `9` |
| Gamepad | stick / d-pad, `A` / `LB` jump | `X` / `RT` | `B` / `Y` / `RB` / `LT` |

Every key can be changed in **Settings → Change controls**. The WASD player can also aim with the mouse (toggle on their slot). Gamepads aim with the right stick. `Esc` or `Start` pauses.

**Gamepads.** Up to four at once. On the same Controls screen you can give Jump, Attack, Grab and Pause up to four buttons each, set the stick deadzone, turn rumble on or off (pads shake when you are hit or knocked out), and let stick-up jump. A live tester shows every connected pad's buttons and sticks. Button names follow the pad (Xbox, PlayStation or Nintendo layouts); pads the browser does not recognise show numbered buttons, which you can rebind to suit. Browsers only reveal a gamepad after its first button press. If a pad in use is unplugged mid-match, a local match pauses.

**Style.** Each fighter's look is yours to pick: body and accent colour, headgear (12), eyes (7) and pattern (6). Use **Style** on a player's slot in Local brawl, or on your own card in an online lobby (also under Settings). Looks never affect play. If two fighters choose the same colour, the lower slot keeps it and the other gets a different one, so nobody is mistaken for someone else. The host's server checks every look it receives.

**Themes.** Settings → Menu theme: Riot, Midnight, Candy, Paper (light) or High contrast. Themes change the menus; the fight itself looks the same.

> Many keyboards cannot register lots of keys held at once ("ghosting"). If a move drops out with four people on one keyboard, use gamepads or spread players across keyboards.

### How a match works
- **Rounds**: last fighter standing takes the round; first to N round wins takes the match. Each round can be on a different stage (**Shuffle**).
- **Lives**: one long round; everyone has N lives and respawns briefly invulnerable.
- Long rounds go to **Overtime**: everyone slowly loses health.
- The less health you have, the further you fly. Off the edge is out.

### Moves
- **Jump** (hold for higher), **wall jump**, **down** to drop through thin platforms or fall faster.
- **Attack**: three-punch combo (the third hits hard), or swing/fire your weapon. An empty gun is thrown.
- **Grab**: pick up a weapon; while holding one, throw it (**down + grab** drops it). Empty-handed with nothing nearby, grab is a **kick** that knocks people flat.
- Swing a melee weapon at a bullet, disc or rocket to **bat it back**.

### Weapons
Melee: Bat, Cleaver, Skewer (long thrust), Mallet (slow, huge knockback). Guns: Pepperbox, Scattergun, Rattler (automatic), Lid Flinger (bouncing discs), Kettle Cannon (rockets). Throwable: Dumpling Bomb (can be caught and thrown back). Melee weapons wear out; guns have limited ammo.

### Stages
| Stage | Hazard |
|---|---|
| Topple Yard | A wrecking ball sweeps the middle; gap between rooftops |
| Slag Works | Molten floor that periodically surges; moving lifts |
| Rip Cut | Conveyor belts feeding into saw blades; a saw on an overhead track |
| Thin Ice | Slippery floor, platforms that crack and fall, icicles from the ceiling |
| Dead Orbit | Low gravity; laser grid that warns, then fires |

Crates can be knocked into people; red barrels explode.

---

## Play online (host from your own PC)

One person hosts. Their PC runs a small Node.js server that both serves the game page and runs the match. Everyone else just needs a browser.

### Host: start the server
1. Install **Node.js 18 or newer** from <https://nodejs.org>.
2. In this folder, double-click **`start-host.bat`** (Windows) or run **`./start-host.sh`** (macOS/Linux).
   It installs the one dependency the first time, starts the server and opens the game.
   Or, by hand:
   ```
   npm install
   node server.js          # port 3000
   node server.js 4000     # or another port
   ```
3. If Windows asks whether Node.js may use the network, allow it on **private networks**.
4. In the game (at <http://localhost:3000>), choose **Host online → Open lobby**. The screen lists the address friends should use, e.g. `192.168.1.20:3000`. The server window prints it too.
5. Add bots to empty slots if you like, pick stage and rules, and press **Start match**.

### Friends: join
- **Same Wi-Fi / LAN**: open `http://192.168.1.20:3000` (the host's address) in a browser, or choose **Join online** and type it.
- **Over the internet**: the host forwards **TCP port 3000** on their router to their PC (look for "port forwarding" in the router's settings; the PC's LAN address is the one the game shows) and shares their **public IP** (search "what is my IP" on the host PC). Friends join `PUBLIC-IP:3000`.
  - No access to the router? Any TCP tunnel works, e.g. `ngrok http 3000` or `cloudflared tunnel --url http://localhost:3000`. Friends open the tunnel's https address, or paste it into Join online.

### What to expect
- Up to 4 fighters; anyone beyond that watches and gets the next free slot.
- If someone disconnects mid-match, a bot takes over their fighter.
- The host can end a match from the Esc menu and remove people from the lobby.
- Good to roughly 150 ms ping. It is a fighting game, so lower is better; LAN is ideal.

### How the netcode works
- The **server is authoritative**: it runs the real simulation at 60 ticks per second and accepts only button presses from clients, never positions.
- It sends **30 snapshots per second**, packed as compact JSON (roughly 1–2 KB each).
- **Your own fighter is predicted** immediately with the same simulation code. Each snapshot says which of your inputs the server has applied; the client rewinds to the server's answer, replays the rest, and blends away any small difference.
- **Other fighters are interpolated**, shown a few ticks in the past between two known snapshots, with the delay adapting to network jitter.
- **Melee lag compensation**: the server checks your swings against where opponents were on your screen (up to 250 ms back).
- Platforms and hazards are pure functions of the tick number, so they never need to be sent at all.

---

## Project layout

```
server.js            host server: static files + WebSocket lobby + authoritative match
load-shared.js       loads the shared game code into Node
public/
  index.html         open this to play locally
  shared/            game rules, identical in browser and server
    core.js          constants and maths helpers
    skins.js         fighter looks: the lists, cleaning, colour clashes
    weapons.js       weapon table (add a weapon = add a row)
    stages.js        stage layouts and hazards as data
    sim.js           one round: physics, combat, items, hazards, scoring
    ai.js            bots: platform pathfinding, hazard avoidance, combat
    match.js         rounds/lives, scores, stage rotation
    codec.js         snapshot packing and interpolation
  client/            browser only
    input.js         keyboards, mouse, gamepads, rebinding
    rig.js           the verlet stick figure hung on each physics capsule
    art.js           every drawing: stages, weapons, fighters, logo
    render.js        camera, HUD, banners
    fx.js            particles, shake, sound cues
    audio.js         synthesised sound effects (Web Audio)
    local.js         local mode
    net.js           online mode: connection, prediction, interpolation
    ui.js, main.js   menus and the frame loop
  vendor/            Matter.js 0.20 (MIT)
  fonts/             Bowlby One, Barlow Semi Condensed (SIL OFL)
test/                headless tests: npm test
```

**Physics.** Each fighter is one Matter.js capsule, held upright while in control and released to tumble when hit hard. The arms, legs, head and headgear are a verlet rig simulated on each screen (`rig.js`), springy while in control and fully limp when knocked down. They are cosmetic, so the network only carries the capsule, and every hit is decided by shapes the server knows about. Jump-through platforms and projectiles are handled outside Matter, since it has neither one-way platforms nor swept bullets.

**Tests.** `npm test` runs headless checks: movement, jump-through platforms, every weapon, ragdoll and recovery, lives and rounds, four-bot matches to completion on every stage in both modes, an end-to-end online match over real WebSockets with simulated lag that measures prediction error against the server, and skin cleaning on both the shared code and the live server.

## Credits and licences

Noodle Riot is free software under the GNU General Public License, version 3: see `LICENSE`. Bundled third-party parts keep their own licences, listed below.

- Code and drawings: original, written for this project.
- [Matter.js](https://brm.io/matter-js/) 0.20.0, MIT licence: `public/vendor/matter-LICENSE.txt`
- [ws](https://github.com/websockets/ws), MIT licence (installed by npm)
- Fonts: Bowlby One (Vernon Adams) and Barlow Semi Condensed (Jeremy Tribby), SIL Open Font License: `public/fonts/`

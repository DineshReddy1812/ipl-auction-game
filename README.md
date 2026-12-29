# IPL Auction Game: 2025 Mega Auction

A single-player recreation of the **IPL 2025 mega auction** in a 3D auction hall. You run one franchise and nine AI franchises bid against you. The auctioneer calls every bid out loud.

Fan-made. Not affiliated with the BCCI or the IPL. No official logos, photos or likenesses are used.

## How to run

Open `index.html` in Chrome or Edge. You need an internet connection, because the 3D engine (three.js) loads from a CDN. Without it the game falls back to a 2D view.

## What's official

| | |
|---|---|
| Player list | All **577** players: the official 574-player final list plus the 3 late additions (Archer, Netravalkar, Tamore), with official player numbers, sets (M1–M2, BA/AL/WK/FA/SP, UBA/UAL/UWK/UFA/USP) and base prices |
| Retentions | Each franchise's official 46 retentions at their real prices |
| Purses | Official deduction rule (the agreed fees or the slab total, whichever is higher): CSK ₹55 Cr, MI ₹45 Cr, RCB ₹83 Cr, KKR ₹51 Cr, SRH ₹45 Cr, DC ₹73 Cr, PBKS ₹110.5 Cr, RR ₹41 Cr, GT ₹69 Cr, LSG ₹69 Cr |
| RTM cards | CSK 1, MI 1, RCB 3, KKR 0, SRH 1, DC 2, PBKS 4, RR 0, GT 1, LSG 1, plus the final-raise procedure |
| Rules | ₹120 Cr purse, squads of 18–25, max 8 overseas, official bid increments |
| Real results | After each hammer you see what actually happened in Jeddah (team, price, RTM, or unsold). The results screen compares your squad with your franchise's real 2025 squad |

Two auction formats:
- **Every player goes under the hammer** (default): all 577 players, set by set in official order.
- **Official 2025 format**: players 1–116 in order, then the accelerated auction, where franchises nominate the players they want.

## What's estimated

- Batting and bowling skill ratings, and playing styles for lesser-known players, are game estimates.
- The 2024 franchise of each player (which decides RTM eligibility) comes from 2024 squads as I know them.
- The roles of some uncapped players in the later mixed sets are inferred from their set.

## Gameplay

- **Auctioneer voice** (on by default). It uses your browser's text-to-speech and prefers an Indian-English voice when one is installed. Lines like *"Next up, lot 12. Rishabh Pant, wicket-keeper batter from India. Starting price, 2 crore."*, *"2 crore 40, Lucknow. Anyone coming for 2 crore 60?"*, *"Fair warning… going once… going twice… Sold!"*
- **Bidding window** of about 1.7 seconds after each call. The window always waits until the auctioneer has finished speaking. Press **BID** or **Space**.
- **3D hall:**
  - **Stage:** a podium with an auctioneer who swings the gavel, and an LED wall with the player profile, purse board and live-bid board.
  - **Franchise tables:** delegates who raise paddles, with team-coloured light beams and a pulsing floor ring for the leading team, plus a floating bid sign.
  - **Atmosphere:** confetti and sweeping moving-head lights on sales, a crowd at the back, and bloom lighting.
  - **Camera:** Broadcast (moves to each bidding table), Wide, My table and Free look modes.
  - **Effects toggle:** turns bloom and shadows off for slower PCs.
- **Controls:** pause, 1×/2×/4× speed, "Sim rest of set", and "Not interested" to fast-forward a lot.

## Data pipeline

`js/data.js` is generated. Don't edit it by hand:

```
node tools/build-data.js
```

| File | Content | Source |
|---|---|---|
| `tools/list2025.json` | official list (number, name, country, base price) | Times Now, "Full list of 574 players" |
| `tools/squads2025.json` | final squads with price and Retained / Auction / RTM | Olympics.com, "IPL 2025 teams and squads" |
| `tools/known-players.js` | hand-rated ratings and playing styles | game estimates |

Set boundaries, 2024 franchises, extra ratings and source fixes (garbled rows, in-season replacements) are in `tools/build-data.js`.

## Project layout

```
index.html       screens + rulebook
css/style.css    styling
js/data.js       generated 2025 player data
js/engine.js     rules, retention deduction, sets, AI valuation, team strength
js/hall3d.js     3D hall (three.js r128 + bloom)
js/people3d.js   puts the Blender people in the hall and animates their bones
js/wikiphotos.js free-licence player photos from Wikipedia
js/people-data.js  the Blender people (packed GLB models, ~7.3 MB)
assets/people/   the same models as .glb files
js/app.js        game flow, auctioneer script & voice, RTM, UI
js/voice.js      Gemini AI auctioneer voice (clip pack, generation, playback)
js/clipsplit.js  cuts a batch recording into clips at the pauses
js/secrets.local.js  your private Gemini API key (don't share this file)
tools/           data build pipeline
tools/blender/   Blender scripts that make the people
```

## Menu, full screen and photos

- **☰ menu** (top left, or press **M**):
  - **Navigation:** Home / new auction, Auction hall, Results.
  - **Squads and players:** My squad, All squads & purses, the searchable **Player database** (all 623 players, with filters, status and real 2025 results), and Sold / Unsold lists.
  - **Game:** Player photos, Settings (voice picker and test, sound, effects, speed), Rules, Full screen.
  - Opening any menu page pauses the auction, and closing it resumes.
- **Full screen** (⛶ button or **F**): the 3D hall fills the screen, with the player card, franchise tables, bid board and BID button as overlays.
- **Player photos:** when a player comes up, the game loads the photo from the player's Wikipedia article. Only freely licensed photos are used (Wikimedia Commons, `pilicense=free`). The credit is shown in the player's details in the Player database. Players are looked up a few at a time as they come up, and the results are cached for 30 days. This needs internet and can be turned off in Settings → *Player photos from Wikipedia*. About half the players, mostly uncapped ones, have no Wikipedia photo. Official IPL photos are copyrighted, so none ship with the game. You can also import your own under Menu → Player photos: choose files or a whole folder named after players, like `rishabh-pant.jpg`. Or open a player in the database and choose **Set photo…**. Photos are cropped to a square, saved only in your browser (IndexedDB), and shown on the player card, the database and the 3D LED screen. Players without a photo get a generated portrait card in their 2024 team's colours.

## Broadcast format

The presentation follows the format of the televised IPL auction (original graphics, no broadcaster branding):

- **Split screen** during a bidding war: live camera boxes of the two competing tables side by side, inside a gold frame with team badges. The bidding team's box glows.
- **Bottom graphic bar:** BASE PRICE | round gold-ringed player portrait + name | CURRENT BID, the two teams' badges, and a small stats table.
- **SOLD band:** a full-width bar in the buying team's colour with scrolling "SOLD" text and "SOLD TO LSG ₹27.00 Cr".
- **Female auctioneer** in a white suit at the podium, beside a championship trophy, using a female text-to-speech voice. Her calls follow real auction phrasing: "This is … from …", "let's open at 2 crore please, do I have a paddle in the room?", "2 40 back to Delhi", "Kolkata comes into the fray", "Rajasthan asks for a moment to think… they come back positive", "Done at 15 crore and 80 lakh, Delhi is out. The bid is on my right with…", "All done, last chance… Sold! Congratulations." Franchises sometimes take a thinking pause before raising.
- **Music and crowd:** original background music, a SOLD fanfare, applause scaled to the price, and a whoosh between sets. All synthesised live in the browser (`js/audio.js`), with no recorded or copyrighted audio. Toggle and volume are in Settings and the 🎵 toolbar button.

## Gemini AI voice

The auctioneer can speak with Google's Gemini text-to-speech instead of the browser voice. Gemini follows plain-English directions, so each kind of call gets its own delivery: calm and warm for introductions, brisk with rising energy for bids, slow and tense for "last chance", thrilled for "Sold!".

- **Setup:** ☰ Menu → Settings → Voice engine → *Gemini AI voice*. The key is read from `js/secrets.local.js`, or from a key you paste in Settings (stored in this browser only). Keep the key private.
- **Voice pack:** Gemini takes 10–30 s per request, too slow to generate during live bidding. So calls are built from short clips (amounts, team phrases, fixed calls, set names, player intros) made in advance and saved in the browser (IndexedDB). Press **Build voice pack** once. Clips are made in batches of up to 20 lines per request and cut at the pauses (`js/clipsplit.js`). A batch that doesn't split cleanly is retried, then split into smaller batches.
- **While the pack builds:** any line whose clips aren't ready yet uses the browser voice, and its clips are queued. The next few players' intros are generated ahead of time.
- **Free-tier keys** allow about 3 speech requests a minute. The builder paces itself, waits when Google asks it to, and stops cleanly if a daily limit is reached. The auction calls (about 500 clips) take roughly 15–20 minutes; all 623 player intros take about 20 more. A key with billing enabled can tick *Billing enabled* to build several times faster.
- **Each AI voice has its own pack.** Changing the voice means building again.

## Online multiplayer

Up to 10 people can play the same auction, each running a franchise from their own computer or phone. The AI runs the remaining franchises.

- **Host:** on the home screen, enter your name and press **Host a room**. Send your friends the 6-letter room code. Pick your franchise, then press **Go to retentions** when everyone has joined.
- **Friends:** open the game, enter your name and the code, press **Join**, then tap a franchise (taken ones are greyed out). Friends who don't pick get a free franchise. Friends' franchises use their official 2025 retentions.
- **During the auction:** everyone sees the 3D hall, TV graphics and auctioneer voice on their own screen. Bids, *Not interested* and *Need a moment* go to the host. RTM, final-raise and match questions pop up on the right person's screen; with no answer within 30 s, the default is used (no RTM, no raise, decline). The host controls pause, speed and "Sim rest of set". In the accelerated round, friends' nominations are picked automatically.
- **If a friend disconnects,** the AI takes over their franchise.
- **How it connects:** the host's browser runs the auction. The other browsers connect to it directly (WebRTC) through PeerJS's free public connection service, so everyone needs internet. No server of your own is needed.
- **Sharing the game:** friends need the game files too. Send them `ipl-auction-game-share.zip` (next to the game folder) and have them unzip it and open `index.html`. It leaves out `js/secrets.local.js`, your private Gemini key.

## Not interested

**Not interested** takes your franchise out of the current player for good: BID shows PASSED until the next player. The other franchises keep bidding at a normal pace, a little brisker once every human has passed. You can't pass while you hold the highest bid.

## Need a moment

During a lot, any human franchise can press **⏱ Need a moment** (or key **T**) once per player. The auctioneer announces "Delhi asks for a moment to think", and bidding waits for 15 seconds or until that franchise bids or passes. **The franchise must bid within those 15 seconds:** if time runs out without a bid, it is out of that player, as if it had pressed Not interested. A bid made during the moment is called as "they come back positive". In the 3D hall, the three people at that table turn to each other and talk it over, and suspense music plays. AI franchises sometimes take a moment too.

## Music

The browser voice works best with Edge's free **Natural** voices (e.g. "Microsoft Neerja Online (Natural)", Indian English). With a Natural voice, each line is spoken in one flowing sentence with its own intonation, only speeding up a little as the bidding heats up.

All music is original and synthesised live in the browser; no recorded or copyrighted audio is used.
- **Between lots:** a calm cinematic bed.
- **While bids come in:** a driving beat and bass layer that gets louder as the bidding heats up, plus a rising hit on every bid.
- **Need a moment:** a low drone, a heartbeat and a ticking clock.
- **SOLD:** a fanfare with a celebration run and applause.
- **UNSOLD:** a falling "let-down" sting.

## AI franchises and prices

AI bidding is tuned against the real 2025 mega auction. Each player's fair price comes from their rating. Each franchise then adjusts it for squad needs, money left per open slot, overseas slots and its own personality, and a random roll decides whether it is interested at all. Most players draw only a few bidders, so typical prices are ₹30 L–₹5 Cr, and only a handful of stars go above ₹15 Cr. Players whose base price is above their worth often go unsold. Franchises short of 18 players fill up at base price in the accelerated rounds. In a simulated all-AI auction, about 175 players are sold (real: 182), the median price is ₹1.5 Cr (real: ₹1.5 Cr) and about 6 go above ₹15 Cr (real: 6).

## 3D people (Blender)

The delegates at the franchise tables, the audience and the auctioneer are real 3D people made in Blender. They use MPFB, the MakeHuman add-on, and its CC0 (public domain) body, clothes and hair assets. There are seven models:
- five men: young and middle-aged Indian, and overseas coach types
- one woman
- the auctioneer

**Tables:** everyone wears the team-management jersey: the T-shirt is recoloured in the game to the franchise colour, with a collar and shoulder yoke in the team's second colour. Most tables are all men. MI, SRH and PBKS have one woman, as at the real tables. The people only match the broad look of the real tables (gender, age, skin tone); they are not likenesses of real people.

**Animation:** the models are rigged, and the game moves their shoulders, elbows, spine and heads:
- **Bidding:** the middle delegate lifts the paddle with a springy, natural motion (simple IK), holds it up with a slight wobble and leans in, and colleagues glance over.
- **Need a moment:** the three turn to each other and talk, with head turns, leaning in, hand gestures and nods.
- **Auctioneer:** raises and strikes the gavel.

**Tables:** round tables with a floor-length cloth, the team banner curved round the front, swivel office chairs, laptops and water bottles. The three delegates sit around the back of the table facing each other.

**Audience:** the seated audience uses the same people with their hands on their laps, in mixed shirt colours. They are baked into instanced meshes, so about 90 of them cost little to draw. If the models can't load, the hall falls back to the simple block figures.

To change or rebuild them (Blender 4.2+ with the MPFB extension and its MakeHuman system assets installed):

```
blender -b --python tools/blender/make_people.py -- assets/people                 # all models -> assets/people/*.glb
blender -b --python tools/blender/make_people.py -- assets/people --only m_suit_a --render   # one model + preview PNG
node tools/blender/pack_people.js                          # assets/people -> js/people-data.js
```

Edit the `CAST` list in `make_people.py` to change skin tone, hair, outfits or age, and `CAST` in `js/people3d.js` to change who sits at which table. The models are packed into a script file because a page opened from disk (file://) can't load .glb files directly.

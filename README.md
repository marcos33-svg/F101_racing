# F101 Racing

A complete 3D Formula racing browser game packaged into a single self-contained HTML build.

## Run & Build

```bash
npm install
npm run dev      # local development server
npm run build    # outputs final single-file game to dist/index.html
```

## Game Flow & Features

1. **Loading Screen (`WheelLoader.tsx`)** — **F101 Racing** branding with a black F1 slick wheel rolling left-to-right across the progress track.
2. **Home Showcase (`Menu.tsx`)** — Unobstructed 3D showcase of the player's car with driver inside (drag to orbit 360°):
   - **Top-left**: Player Profile & Avatar (built-in F1 helmets or upload custom photo).
   - **Top-right**: Settings (Graphics, Volume, Music, Racing Line, Camera, and **Mobile Gyro Tilt** steering with Accelerate / Brake / Boost pedals only).
   - **Bottom-left**: **Customise** opens the 3D studio (themes, paint, car details).
   - **Bottom-right**: **PLAY** button (`Play vs Bots` or `Play vs Friends`).
3. **Customise Studio (`Customise.tsx`)**: **Themes** holds seven colour palettes distilled from the reference art — Frost Dragon, King Cobra, Wildfire, Blue Velocity, Iron Man, Captain America and Doctor Doom — applied as bodywork colours, never as photos, plus a no-theme option. **Paint** adjusts presets and custom Body/Trim/Accent colours and the livery pattern. **Details** sets the constructor, car number and uppercase driver name. **Save car** commits the preview to this browser; only the theme id travels over the network in friends matches.
4. **Play vs Bots (`Menu.tsx`)** — Select **Easy / Medium / Hard** and any of the **4 maps or Random**, then start.
5. **Play vs Friends (`Friends.tsx`)** — **Same Wi-Fi (Offline)** or **Online**, **Create or Join**, **2 to 8 players**, **1 to 6 laps**, any of the **4 maps or Random** (host can change map & laps while waiting). Match start runs the wheel-loading sync screen to load other players' customisations temporarily for that match only. Name & car customisation are locked during play mode.
6. **Start Lights & Race HUD (`RaceUI.tsx`, `road.ts`)** — 5 red lights sequence, then **all 5 lights turn green simultaneously** when the match starts. Includes Camera switcher, Reset, Mute, and Stop/Pause menu (Resume, Restart, Settings, or Go to Home Page).
7. **Animated Scorecard (`Scorecard.tsx`)** — Animated **1st, 2nd, 3rd** podium with driver names, avatars & times, plus **Download PNG** and **Share** scorecard actions.

## Vehicle and sound

The same car model runs in the garage and on track. `src/game/themes.ts` defines the colour palettes and `livery.ts` applies them to the curved panels. `src/game/sim/contact.ts` finds contact points on the car outline for glancing, side and front impacts. The resulting normal and closing speed drive body motion, debris, stereo sound and haptics. `src/game/Audio.ts` synthesises the engine and effects locally, without streamed audio.

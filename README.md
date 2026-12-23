# Fish Tank for Flexbar

An animated aquarium across the whole [ENIAC Flexbar](https://www.eniacelec.com/products/flexbar),
with one fish per Claude Code session.

![Both themes: fish swim, a tap shows the session names, a shark passes](docs/demo.gif)

Needs a Mac with Apple Silicon, a Flexbar with FlexDesigner, and [Claude Code](https://code.claude.com) with
the session hooks from [claude-code-mac-notify](https://github.com/Fengyu-Xu-99/claude-code-mac-notify)
(`install-menu.sh`), which write the per-session state the tank reads. Without the hooks, only
sessions from the Claude desktop app show up. Everything stays on your Mac; the only network call
is the public NWS weather forecast.

- **One fish per session.** Every Claude Code session on this Mac (terminal hooks and the
  desktop app) is a fish. Colour is status: green working, blue finished and waiting for
  review, yellow needs your answer or a permission, gray idle. Waiting and review are
  sticky until you act; working goes gray after 90 s of silence; a session gone 4 h is
  removed.
- **Fish grow with the conversation.** Size follows the transcript size on a log scale,
  18 px for a fresh session, 40 px at 25 MB and up.
- **Every fish is its own.** Body (eight species), shade, pace and tail beat come from the
  session id, so a session looks the same every day.
- **Tap** the tank and every session's name shows above its fish for four seconds.
- **Two looks.** `classic` (blue water, light rays, sand, darkens after dusk) and `cyber`
  (neon outlines, magenta grid, scanlines). `auto` is classic before noon, cyber after.
- **Weather** at the surface from the NWS forecast for Fort Lauderdale: rain, snow,
  thunderstorms with a small bolt, overcast dimming.
- **Visitors** now and then: a shark that scatters the fish, a submarine, a crab.
- **Music.** When Apple Music is playing, everything swims to the tempo.

## Install

Download `com.fengyu.fish_tank.flexplugin` from the
[latest release](https://github.com/Fengyu-Xu-99/flexbar-fish-tank/releases/latest) and
import it in FlexDesigner, or build it yourself:

```sh
npm install
npm run build
npm run plugin:pack
npm run plugin:install
```

Drag **Fish Tank** onto a page. It is a single 2170 px key, the full width of the strip.
Pick the theme in the key's panel; it applies the next time the page loads (swipe away
and back).

## Develop

```sh
npm run check      # node --test: simulation, state, weather, music, daylight
npm run preview    # preview.png: both themes, frames, tap, visitors, weather, dusk, zoom
npm run demo       # docs/demo.gif for this README
npm run build      # rollup, then vendor @napi-rs/canvas into the plugin backend
npm run plugin:validate
node src/soak.ts 20000   # render soak; run one at a time, it is CPU heavy
```

The plugin logs a one-line report every 5 s (`[tank] 5s: ...`): frames sent, failures,
draw latency, PNG size, RSS and theme. Logs are under
`~/Library/Application Support/FlexDesigner/data/plugins/com.fengyu.fish_tank/logs/`.

## How it draws

The tank is an ordinary key drawn with `plugin.draw` at 12 fps. The host composites it
with the other keys on the page and still delivers taps. `directDraw` was the first
attempt: it paints the whole strip, kills every tap on the page, and its diff updates
are broken in FlexDesigner 2.2.5.

The backend ships its own copy of `@napi-rs/canvas` so it never depends on the one
bundled with FlexDesigner. Never copy one canvas onto another per frame: that call leaks
about 0.4 MB each in canvas 0.1.100.

## Release

Bump `version` in `manifest.json` and `package.json`, commit, then push a tag with the same
number. The workflow builds on a macOS runner and attaches the `.flexplugin` to the release.

macOS only, because that is what it was built and tested on.

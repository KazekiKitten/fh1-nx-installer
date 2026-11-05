# FH1-nx installer

**Open it here: https://kazekikitten.github.io/fh1-nx-installer/**

The installer page for FH1-nx. You give it your own copy of Forza Horizon (an ISO, or the extracted folder) and it
gives you a zip of `fh1-nx/game_root/` to extract into `sdmc:/switch/`. It all runs in your browser, so your game files
never get uploaded. The program, its shader files and its settings come from the
[releases page](https://github.com/KazekiKitten/fh1-nx/releases), not from here.

## What it does

1. Checks `default.xex` (SHA-256) against `release/manifest.json`. Only the USA retail disc (MS-2505) is supported.
2. Streams the zip to disk through the service worker, so the ~7 GB zip never has to fit in memory.

The zip:

```text
fh1-nx/
  game_root/          (every file of the disc but $SystemUpdate)
```

## Layout

- `index.html`, `app.js`: the page
- `worker.js`: builds the package off the main thread
- `sw.js`: streams the download, keeps the page for offline use
- `lib/`: disc and zip code, the package
- `release/manifest.json`: the supported disc (its `default.xex` SHA-256)
- `test/`: Node scripts that run the same code as the page

## Building and testing

```sh
python3 serve.py 8193                              # then open http://127.0.0.1:8193/
node test/package_node.mjs <game .iso or folder> out.zip
```

The page is served by GitHub Pages from the `main` branch.

## License

GPL-3.0 (see LICENSE). Third-party parts are listed in NOTICES.md.

Forza Horizon is a trademark of Microsoft. This project isn't affiliated with Microsoft, Playground Games, Turn 10 or
Nintendo. The game files come from your own copy, read in your browser; the page hosts nothing of the game.

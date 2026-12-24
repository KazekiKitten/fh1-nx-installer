# FH1-nx installer
this is not the main page for the game, only the installer. 
Main page at https://github.com/KazekiKitten/fh1-nx

**Open it here: https://kazekikitten.github.io/fh1-nx-installer/**

The installer page for FH1-nx. You give it your own copy of Forza Horizon (an ISO or extracted folder), and optionally
Xbox 360 Title Update 4 (`4000D145`), Xbox 360 Marketplace DLC packages (STFS containers, `.zip` archives, or
extracted `4D5309C9` folders), and your own `Lossless.dll` from Lossless Scaling for LSFG frame generation. It builds
a ready-to-extract zip for `sdmc:/switch/`: `fh1-nx.zip` with the game, or `fh1-nx-addons.zip` with only the extras you
pick (DLC, Title Update 4 and the LSFG cache, in any combination, without the ISO). Everything runs locally in your
browser: your files never get uploaded. The program and its shader files come from the
[releases page](https://github.com/KazekiKitten/fh1-nx/releases), not from here.

## What it does

1. **Base game (optional):** Checks `default.xex` against `release/manifest.json` (USA and European retail discs
   MS-2505, identified by SHA-256 or XEX media ID; the Europe/Asia disc includes Russian voice acting) and copies
   everything except `$SystemUpdate/` into `fh1-nx/game_root/`.
2. **Title Update 4 (optional):** Unpacks a raw STFS TU4 package, `.zip`, or extracted folder, verifies all 4 canonical
   files (`default.xexp`, `media.zip`, `SpeechFacade_default.xexp`, `XMediaFacade_default.xexp`) against
   `release/tu4_catalog.json`, and writes them into `fh1-nx/title-update-v4/`.
3. **Marketplace DLC (optional):** Unpacks Xbox 360 STFS DLC packages (or `.zip` archives / pre-extracted folders),
   rejects known-corrupt dumps (such as the damaged Rally Expansion dump) via `release/dlc_catalog.json`, merges
   multi-variant `license_mask` flags, and writes both the extracted files and exact 332-byte `.header` metadata into
   `fh1-nx/dlc/0000000000000000/4D5309C9/`.
4. **LSFG frame generation (optional):** You pick the mode (off, 30x2, 25x2, 20x2) and quality (Performance or
   Quality), and select your `Lossless.dll`. The page prepares FH1-nx's LSFG shader cache from it in the browser
   (the vendored WASM preparer in `wasm/`: lsfg-deko3d + SPIRV-Cross + UAM, from blacklight_reswitch) for both
   Performance and Quality, writes the cache into `fh1-nx/lsfg/Cache/`, and adds `fh1nx.toml` with the chosen
   `fh1_lsfg` / `fh1_lsfg_quality`. Extract the release zip first so this `fh1nx.toml` wins. An add-on zip
   never contains `fh1nx.toml`, so it keeps the settings of an installed game. Without the cache the
   game runs without frame generation; the mode can also be changed in-game (Settings → Performance).
5. Streams the zip to disk through the service worker, so multi-gigabyte archives never have to fit in memory.

The zip:

```text
fh1-nx/
  game_root/                                      (optional: base disc files)
  title-update-v4/                                (optional: verified TU4 files)
  dlc/0000000000000000/4D5309C9/
    00000002/<PACKAGE_ID>/...                     (optional: extracted DLC payloads)
    Headers/00000002/<PACKAGE_ID>.header          (optional: ContentManager metadata)
  lsfg/Cache/{Performance,Quality}/               (optional: LSFG shader cache from your Lossless.dll)
  fh1nx.toml                                      (optional: only with the base game and LSFG mode enabled)
```

## Layout

- `index.html`, `app.js`: the page
- `worker.js`: builds the package off the main thread
- `sw.js`: streams the download, keeps the page for offline use
- `lib/`: ISO (`iso.js`), STFS (`stfs.js`), ZIP reader (`unzip.js`), streaming ZIP writer (`zip.js`), packager (`installer.js`),
  and the LSFG preparer loader (`lsfg.js`)
- `wasm/lsfgprep-bundle.js`: the LSFG shader-cache preparer built to WebAssembly (vendored from blacklight_reswitch)
- `release/`: `manifest.json` (supported discs: USA and Europe, by SHA-256 or XEX media ID), `tu4_catalog.json` (Title Update 4), `dlc_catalog.json` (21 FH1 DLC packs),
  `fh1nx_template.toml` (copy of FH1-nx's `app/fh1_switch.toml`; refresh it with each FH1-nx release)
- `test/`: Node CLI packager and automated test suite

## Building and testing

```sh
python3 serve.py 8193                              # then open http://127.0.0.1:8193/
node test/stfs_node_test.mjs                       # automated STFS / .header / unzip / packaging / LSFG tests
node test/package_node.mjs <game .iso or folder> out.zip
node test/package_node.mjs --tu4 <tu4_stfs_or_dir> --dlc <pack1> --dlc <pack2.zip> fh1-nx-addons.zip
node test/package_node.mjs --lossless-dll <Lossless.dll> fh1-nx-addons.zip
```

The page is served by GitHub Pages from the `main` branch.

## License

GPL-3.0 (see LICENSE). Third-party parts are listed in NOTICES.md.

Forza Horizon is a trademark of Microsoft. This project isn't affiliated with Microsoft, Playground Games, Turn 10 or
Nintendo. The game, update, and DLC files come from your own copies, read in your browser; the page hosts nothing of
the game.

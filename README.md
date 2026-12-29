[![Build](https://github.com/lilfeelz/totem/actions/workflows/zmk-build.yml/badge.svg)](https://github.com/lilfeelz/totem/actions/workflows/zmk-build.yml)
[![Docs](https://github.com/lilfeelz/totem/actions/workflows/zmk-docs.yml/badge.svg)](https://docs.lilfeelz.org/totem/)

# TOTEM ZMK Configuration

ZMK firmware for the [TOTEM](https://github.com/GEIGEIGEIST/TOTEM), a 38-key split
column-staggered keyboard on Seeed XIAO BLE (nRF52840). Five layers: BASE, NAV, SYM, FUN, EDIT.

The keymap is drawn at [docs.lilfeelz.org/totem](https://docs.lilfeelz.org/totem/).
The visual editor is published at [docs.lilfeelz.org/totem/editor/](https://docs.lilfeelz.org/totem/editor/) (enable `brave://flags/#file-system-access-api` in Brave for direct disk saves; clipboard, paste, drag-drop, and download work without it). Keyboard highlights: `Left`/`Right` jump halves, `H`/`L`/`[`/`]`/`1`-`9` switch layers, `hjkl` move keys, `s` hints, `Enter` edit, `.` repeat, `g c` combos, `g b` behaviors, `g l` layers, `g r` raw labels, `g d` diff, `:paste`/`:copy`/`:source`.

## Quickstart

```sh
$EDITOR config/totem.keymap
make edit       # open the local keyboard-driven editor in Brave
make test       # run editor unit tests
make validate   # parse the keymap
make            # build/{totem_left,totem_right,settings_reset}.uf2
```

CI builds the firmware on every push. Toolchain setup and flashing:
[docs/totem/flashing.md](docs/totem/flashing.md).

## Layout

```text
config/               keymap, conf, west pin, shield definition
editor/               zero-backend keyboard-driven keymap editor
docs/                 HonKit docs site (npx honkit serve docs)
```

The same layout is mirrored in a kanata config for macOS in `lilfeelz/.files`.

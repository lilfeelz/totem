[![Build](https://github.com/lilfeelz/totem/actions/workflows/zmk-build.yml/badge.svg)](https://github.com/lilfeelz/totem/actions/workflows/zmk-build.yml)
[![Docs](https://github.com/lilfeelz/totem/actions/workflows/zmk-docs.yml/badge.svg)](https://docs.lilfeelz.org/totem/)

# TOTEM ZMK Configuration

ZMK firmware for the [TOTEM](https://github.com/GEIGEIGEIST/TOTEM), a 38-key split
column-staggered keyboard on Seeed XIAO BLE (nRF52840). Five layers: BASE, NAV, SYM, FUN, EDIT.

The keymap is drawn at [docs.lilfeelz.org/totem](https://docs.lilfeelz.org/totem/).

## Quickstart

```sh
$EDITOR config/totem.keymap
make validate   # parse the keymap
make            # build/{totem_left,totem_right,settings_reset}.uf2
```

CI builds the firmware on every push. Toolchain setup and flashing:
[docs/totem/flashing.md](docs/totem/flashing.md).

## Layout

```text
config/totem.keymap   the keymap
config/totem.conf     sleep, Bluetooth, idle
config/west.yml       ZMK pin
config/boards/        shield definition
docs/                 HonKit docs site (npx honkit serve docs)
```

The same layout is mirrored in a kanata config for macOS in `lilfeelz/.files`.

# Building & Flashing

## Local Build

```sh
make              # writes build/{totem_left,totem_right,settings_reset}.uf2
make totem_left   # build one shield
```

`make clean` clears build outputs. The west workspace lives in `~/.cache/zmk-totem`, outside the repo, because this repo is itself a Zephyr module.

## First-time setup

```sh
brew install cmake ninja dtc gperf ccache
uv tool install west
# Zephyr SDK 0.17.0 (arm-zephyr-eabi) from github.com/zephyrproject-rtos/sdk-ng/releases,
# extracted to ~/zephyr-sdk-0.17.0 (west sdk install does not work with CMake 4)
make update
uv tool install west --force --with-requirements ~/.cache/zmk-totem/zephyr/scripts/requirements-base.txt
```

## GitHub Actions

CI builds in an isolated west workspace on push to `main`. Firmware artifacts live under [Actions](https://github.com/lilfeelz/totem/actions/workflows/zmk-build.yml).

## Flashing

1. Enter bootloader (double-tap reset on XIAO BLE)
2. Copy the `.uf2` file to the mounted mass-storage device
3. Device resets automatically; flash left half first and label controllers before soldering

## Debugging

The BT_SEL profile switch can hang. To read the USB log, flash the UF2 from the `totem_left_debug-xiao_ble__zmk-zmk` artifact of the latest [zmk-build](https://github.com/lilfeelz/totem/actions/workflows/zmk-build.yml) run.

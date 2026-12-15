# Third-Party Notices

This application (六日 / Six Days Music) includes or adapts the following third-party works. All third-party code and data remain under their respective licenses.

## Source recovery and format-conversion references

The source-recovery implementation uses endpoint flow and compatibility notes adapted from:

- `HRuiCcc/RuiC-MusicDock` - https://github.com/HRuiCcc/RuiC-MusicDock
- `HRuiCcc/music-geshizhuanhuan` - https://github.com/HRuiCcc/music-geshizhuanhuan

Both projects are licensed under the MIT License.

## Local encrypted music decryption

The local encrypted-file decryption in `js/app-local-unlock.js` (NetEase NCM, QQ Music QMC v1/v2, Kugou KGM/KGMA/VPR, Kuwo KWM) and the synthetic fixture builders in `scripts/test-local-unlock.mjs` are adapted from the format decoders and test builders in `HRuiCcc/music-geshizhuanhuan` (MIT License), in particular `music_unlock/formats/*.py`, `music_unlock/ciphers.py`, and `tests/builders.py`.

The Kugou public key (`vendor/kugou_key.xz`) and the QMC v1 static key are public key material distributed by `music-geshizhuanhuan`; as documented there, this material originates from the MIT-licensed `unlock-music` / `um-crypto` projects (https://github.com/unlock-music) and is used as data only, without their code.

## XZ decompression

`vendor/xz-decompress.js` is the browser bundle from `xz-decompress` 0.2.3 (https://github.com/httptoolkit/xz-decompress, https://www.npmjs.com/package/xz-decompress), reproduced unmodified. It is used only to decompress the bundled Kugou public key at runtime. It is distributed under the MIT License and is:

- based on `xzwasm` (c) Steve Sanderson, MIT License - https://github.com/SteveSanderson/xzwasm
- containing `xz-embedded` by Lasse Collin and Igor Pavlov, Public Domain - https://tukaani.org/xz/embedded.html
- containing `walloc` (c) 2020 Igalia, S.L., MIT License - https://github.com/wingo/walloc

The bundle header retains these notices.

## MIT License

### music-geshizhuanhuan

Copyright (c) 2026 HRuiCcc
Copyright (c) 2026 music-geshizhuanhuan contributors

### xz-decompress

Copyright (c) Tim Perry and xz-decompress contributors

### xzwasm

Copyright (c) Steve Sanderson

### walloc

Copyright (c) 2020 Igalia, S.L.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## xz-embedded Public Domain notice

`xz-embedded` by Lasse Collin and Igor Pavlov is placed in the public domain. See https://tukaani.org/xz/embedded.html for the upstream statement and source.

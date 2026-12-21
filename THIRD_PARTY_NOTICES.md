# Third-party notices

This project uses the following open-source components:

- [v86](https://github.com/copy/v86), BSD-2-Clause. The SeaBIOS and VGA BIOS binaries are served from the pinned v86 source revision.
- [Tiny Core Linux 11.0](https://www.tinycorelinux.net/), booted from the upstream v86 test image. The base ISO is distributed unmodified; licenses vary by included component.
- [JWM](https://joewing.net/projects/jwm/), GPL-2.0, and its TinyCore extensions are supplied in `public/tinycore-jwm-store.img`. The extensions are downloaded from the official TinyCore 11.x x86 repository by `scripts/build-tinycore-store.ps1`; each package retains its own license.
- Guest network access uses the third-party public WISP service at `wisp.freewisp.org`; the service is not bundled with this project.

## v86 — BSD 2-Clause License

Copyright (c) 2012, The v86 contributors

All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## SeaBIOS — GNU LGPL v3

The SeaBIOS binaries are served directly from the v86 repository. Its applicable license text is available at [bios/COPYING.LESSER](https://github.com/copy/v86/blob/master/bios/COPYING.LESSER).

## Tiny Core Linux

The TinyCore 11.0 base image is based on the test image referenced by the [v86 project](https://github.com/copy/v86/blob/master/Readme.md). The separate JWM extension store contains TinyCore extensions. Licenses vary by included component; consult the [Tiny Core Linux project](https://www.tinycorelinux.net/) and its source materials for component-specific terms.

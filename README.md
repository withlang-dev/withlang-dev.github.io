# withlang.org

The website for **With** — an ergonomics-first systems language. Served at
<https://withlang.org> via GitHub Pages (custom domain in `CNAME`).

The language itself lives at
[withlang-dev/with](https://github.com/withlang-dev/with).

## What's here

| Path | Purpose |
|---|---|
| `index.html` | The landing page. One self-contained file: inline CSS + vanilla JS, no build step. |
| `installer/install.sh` | Unix (macOS / Linux) installer — the primary install path. |
| `installer/install.ps1` | Windows PowerShell installer. |
| `installer/install.cmd` | Windows `cmd.exe` wrapper (fetches and runs `install.ps1`). |
| `assets/` | Homepage images, posters and videos. |
| `waves/` | Standalone [Waves](https://withlang.org/waves/) WebAssembly build. The homepage loads it on request. |
| `.github/workflows/installer-uat.yml` | Installer UAT — see below. |
| `CNAME` | `withlang.org`. |

The installer scripts are copies of the canonical ones in
[`withlang-dev/with/scripts/`](https://github.com/withlang-dev/with/tree/main/scripts).
They download a single self-contained compiler binary from the latest GitHub
release and place it in `~/.local/bin` (override with `WITH_INSTALL_DIR`).

## Install a user runs

```sh
# macOS / Linux
curl -fsSL https://withlang.org/installer/install.sh | sh
```
```powershell
# Windows (PowerShell)
irm https://withlang.org/installer/install.ps1 | iex
```

## Installer UAT

`.github/workflows/installer-uat.yml` guards the primary install path so it
can't silently break:

- **release-asset** (every push + daily): the checked-in scripts install the
  latest release binary on macOS, Linux, and Windows, then run
  `with -e 'print(...)'` to prove the result is a working compiler.
- **hosted** (daily + manual): the exact command the site tells users to run,
  fetched from the live `withlang.org`, end to end on all three OSes.

## Develop

The landing page has no build step. Serve the repository over HTTP to test
the live demo. Run `python3 -m http.server 8098 --bind 127.0.0.1` here, open
[the showcase](http://127.0.0.1:8098/#waves) and choose **Run live demo**.
Check **Stop demo** and [the standalone page](http://127.0.0.1:8098/waves/).

To update the demo, build [withlang-dev/waves](https://github.com/withlang-dev/waves)
with `with build :wasm` in that checkout. Copy the contents of `out/site/`
into `waves/` and `docs/waves.jpg` to `assets/waves-poster.jpg`. The Pages
workflow publishes these static files directly.

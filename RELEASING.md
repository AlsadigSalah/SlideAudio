# Publishing a release of the command-line tool

Releases are built automatically by GitHub Actions (`.github/workflows/release.yml`) whenever a tag that starts with `v` is pushed. Each release gets ready-made programs for six systems:

| File | System |
|---|---|
| `slideaudio-windows-amd64.exe` | Windows 10 or 11 on a normal PC |
| `slideaudio-windows-arm64.exe` | Windows on ARM |
| `slideaudio-darwin-arm64` | Mac with Apple Silicon (M1 and later) |
| `slideaudio-darwin-amd64` | Mac with an Intel processor |
| `slideaudio-linux-amd64` | Linux on a normal PC |
| `slideaudio-linux-arm64` | Linux on ARM (Raspberry Pi); may also run in Termux on Android |

## Release v1.0.0

1. **Check that it works on your machine.** From the repository folder:
   ```bash
   go vet ./...
   go test ./...
   bash cmd/slideaudio/testdata/smoke.sh
   ```
2. **Push your latest changes to the `main` branch** and open the repository's **Actions** tab. Wait for the **CI** run to turn green.
3. **Allow the workflow to publish:** *Settings, Actions, General, Workflow permissions, Read and write permissions, Save*.
4. **Create and push the tag:**
   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```
   (Or on GitHub: *Releases, Draft a new release, Choose a tag, type `v1.0.0`, Create new tag, Publish release*.)
5. **Wait two to four minutes.** The **Release** run in the Actions tab builds all six programs. When it finishes, the **Releases** page shows `v1.0.0` with the files attached.

## If something goes wrong

- **A build fails:** open the run in the Actions tab and read the red step. Fix the code, push it, then move the tag:
  ```bash
  git tag -d v1.0.0
  git push origin :refs/tags/v1.0.0
  git tag v1.0.0
  git push origin v1.0.0
  ```
  If a release was already created, delete it on the Releases page first.
- **Without GitHub Actions:** build everything yourself and upload the files by hand.
  ```bash
  bash scripts/build-all.sh          # Linux, macOS, Git Bash
  .\scripts\build-all.ps1            # Windows PowerShell
  ```
  The programs appear in `dist/`. On the Releases page choose *Draft a new release*, create the tag `v1.0.0`, drag the files in, and publish.

## Later versions

Use the next number: `v1.0.1` for small fixes, `v1.1.0` for new features. The steps are the same.

## Notes for people who download the programs

- **Mac:** the programs are not signed by Apple, so allow one by running `chmod +x slideaudio-darwin-arm64` and `xattr -d com.apple.quarantine slideaudio-darwin-arm64`.
- **Linux and Termux:** run `chmod +x` on the file first.
- **All systems:** ffmpeg must also be installed. See the [command-line guide](cmd/slideaudio/README.md).

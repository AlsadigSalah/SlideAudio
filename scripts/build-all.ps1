# Builds the command-line tool for every supported system into .\dist
# Needs only Go 1.21 or newer. Run in PowerShell:  .\scripts\build-all.ps1
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
New-Item -ItemType Directory -Force dist | Out-Null
$targets = @(
  @("linux", "amd64"), @("linux", "arm64"),
  @("darwin", "amd64"), @("darwin", "arm64"),
  @("windows", "amd64"), @("windows", "arm64")
)
$env:CGO_ENABLED = "0"
foreach ($t in $targets) {
  $os = $t[0]; $arch = $t[1]
  $ext = ""
  if ($os -eq "windows") { $ext = ".exe" }
  Write-Host "building $os/$arch"
  $env:GOOS = $os; $env:GOARCH = $arch
  go build -trimpath -ldflags "-s -w" -o "dist/slideaudio-$os-$arch$ext" ./cmd/slideaudio
}
Remove-Item Env:GOOS, Env:GOARCH, Env:CGO_ENABLED
Get-ChildItem dist

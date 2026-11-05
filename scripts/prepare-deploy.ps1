$ErrorActionPreference = "Stop"

$workspace = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$deploy = Join-Path $workspace "deploy-web"

if (-not $deploy.StartsWith($workspace, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "Deploy path is outside the workspace: $deploy"
}

if (Test-Path -LiteralPath $deploy) {
  Remove-Item -LiteralPath $deploy -Recurse -Force
}
New-Item -ItemType Directory -Path $deploy | Out-Null

$files = @(
  "index.html",
  "login.html",
  "tma-teacher-portal-vault.html",
  "select.html",
  "confirm.html",
  "waiting.html",
  "exam.html",
  "result.html",
  "report.html",
  "exam-math.html",
  "exam-reading.html",
  "exam-science.html",
  "ai-studio.html",
  "tma-question-bank-vault.html",
  "script.js",
  "style.css",
  "_headers",
  "_redirects"
)

foreach ($relativePath in $files) {
  $source = Join-Path $workspace $relativePath
  if (-not (Test-Path -LiteralPath $source)) {
    throw "Missing deploy source: $relativePath"
  }
  Copy-Item -LiteralPath $source -Destination (Join-Path $deploy $relativePath) -Force
}

foreach ($folder in @("css", "js")) {
  Copy-Item -LiteralPath (Join-Path $workspace $folder) -Destination (Join-Path $deploy $folder) -Recurse -Force
}

$embeddedExamFallback = Join-Path $deploy "js\tsa001-fallback.js"
if (Test-Path -LiteralPath $embeddedExamFallback) {
  Remove-Item -LiteralPath $embeddedExamFallback -Force
}

$deployAssets = Join-Path $deploy "assets"
New-Item -ItemType Directory -Path $deployAssets -Force | Out-Null
foreach ($logo in @("mytsa.png", "mytsa.svg", "tsa.png", "tsa-badge.png")) {
  $logoSrc = Join-Path $workspace "assets\$logo"
  if (Test-Path -LiteralPath $logoSrc) {
    Copy-Item -LiteralPath $logoSrc -Destination (Join-Path $deployAssets $logo) -Force
  }
}

$forbidden = @("data", "supabase", "cloudflare", "scratch")
foreach ($folder in $forbidden) {
  if (Test-Path -LiteralPath (Join-Path $deploy $folder)) {
    throw "Heavy or private folder leaked into deploy package: $folder"
  }
}

$size = (Get-ChildItem -LiteralPath $deploy -Recurse -File | Measure-Object Length -Sum).Sum
Write-Host ("Cloudflare Pages package ready: {0:N2} MB" -f ($size / 1MB))
Write-Host "Large assets and exam JSON remain on Cloudflare R2."

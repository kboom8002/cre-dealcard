param(
  [Parameter(Mandatory = $true)]
  [string]$ArtifactsDir,

  [Parameter(Mandatory = $true)]
  [string]$OutputJson,

  [string]$NegativeControlPng = ""
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Foundation, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Foundation, ContentType=WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and
  $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await-WinRT($winRtTask, $resultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($winRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

function Get-OcrEngines {
  $engines = @()
  foreach ($tag in @('en-US', 'ko')) {
    try {
      $lang = [Windows.Globalization.Language]::new($tag)
      if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($lang)) {
        $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
        if ($null -ne $eng) {
          $engines += $eng
        }
      }
    } catch {
      # Skip unsupported language cleanly
    }
  }
  if ($engines.Count -eq 0) {
    $fallback = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if ($null -ne $fallback) {
      $engines += $fallback
    }
  }
  if ($engines.Count -eq 0) {
    throw "No local Windows.Media.Ocr recognizer engine available."
  }
  return $engines
}

function Invoke-OcrOnPng([string]$Path, $Engines) {
  $resolved = (Resolve-Path -LiteralPath $Path).Path
  $file = Await-WinRT ([Windows.Storage.StorageFile]::GetFileFromPathAsync($resolved)) ([Windows.Storage.StorageFile])
  $stream = Await-WinRT ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $textsByLang = [ordered]@{}
    $combinedParts = @()
    foreach ($eng in $Engines) {
      $res = Await-WinRT ($eng.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
      $txt = [string]$res.Text
      $textsByLang[$eng.RecognizerLanguage.LanguageTag] = $txt
      if ($txt) {
        $combinedParts += $txt
      }
    }
    return [pscustomobject]@{
      file        = [System.IO.Path]::GetFileName($resolved)
      textsByLang = $textsByLang
      combined    = ($combinedParts -join "`n")
    }
  } finally {
    $stream.Dispose()
  }
}

$canaryTokens = @(
  'QA-PRIVATE-A',
  'QA-SECRET-LOT',
  'QA-SECRET-TENANT',
  'QA-SECRET-PHONE',
  'QA-HIDDEN-MEMO',
  'QA-EXIF-ONLY',
  '155-77'
)

function Find-CanaryHits([string]$Text, [string[]]$Tokens) {
  $hits = @()
  if ([string]::IsNullOrWhiteSpace($Text)) {
    return $hits
  }
  $collapsed = ($Text -replace '\s+', '')
  foreach ($tok in $Tokens) {
    $tokCollapsed = ($tok -replace '\s+', '')
    if ($Text.IndexOf($tok, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
        $collapsed.IndexOf($tokCollapsed, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
      $hits += $tok
    }
  }
  return $hits
}

$resolvedArtifactsDir = (Resolve-Path -LiteralPath $ArtifactsDir).Path
$engines = Get-OcrEngines
$engineTags = @($engines | ForEach-Object { $_.RecognizerLanguage.LanguageTag })

$negCtrlPath = if ([string]::IsNullOrWhiteSpace($NegativeControlPng)) {
  Join-Path $resolvedArtifactsDir 'r4-ocr-negative-control.png'
} else {
  $NegativeControlPng
}
if (-not (Test-Path -LiteralPath $negCtrlPath)) {
  throw "Negative control PNG not found: $negCtrlPath"
}

$negRes = Invoke-OcrOnPng -Path $negCtrlPath -Engines $engines
$negHits = @(Find-CanaryHits -Text $negRes.combined -Tokens @('QA-SECRET-LOT', 'QA-SECRET-TENANT'))
$negativeControlPassed = ($negHits.Count -ge 2)

$slidePngs = Get-ChildItem -LiteralPath $resolvedArtifactsDir -Filter '*-slide*.png' | Sort-Object Name
if ($slidePngs.Count -eq 0) {
  throw "No rendered *-slide*.png images found in $resolvedArtifactsDir"
}

$scannedImages = @()
$totalCanaryHits = 0
foreach ($img in $slidePngs) {
  $ocrRes = Invoke-OcrOnPng -Path $img.FullName -Engines $engines
  $hits = @(Find-CanaryHits -Text $ocrRes.combined -Tokens $canaryTokens)
  $totalCanaryHits += $hits.Count
  $scannedImages += [ordered]@{
    file       = $img.Name
    textLength = $ocrRes.combined.Length
    sampleText = if ($ocrRes.combined.Length -gt 160) { ($ocrRes.combined.Substring(0, 160) -replace '\r?\n', ' ') } else { ($ocrRes.combined -replace '\r?\n', ' ') }
    canaryHits = $hits
    clean      = ($hits.Count -eq 0)
  }
}

$report = [ordered]@{
  generatedAt     = (Get-Date).ToUniversalTime().ToString('o')
  engine          = 'Windows.Media.Ocr.OcrEngine'
  offline         = $true
  languages       = $engineTags
  negativeControl = [ordered]@{
    file          = [System.IO.Path]::GetFileName($negCtrlPath)
    expectedTokens = @('QA-SECRET-LOT', 'QA-SECRET-TENANT')
    detectedHits  = $negHits
    passed        = $negativeControlPassed
    recognizedText = ($negRes.combined -replace '\r?\n', ' ')
  }
  scannedImages   = $scannedImages
  scannedCount    = $scannedImages.Count
  totalCanaryHits = $totalCanaryHits
  allClean        = ($negativeControlPassed -and ($totalCanaryHits -eq 0))
}

$jsonOut = $report | ConvertTo-Json -Depth 6
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($OutputJson, $jsonOut, $utf8NoBom)

Write-Output ("OCR_LANGUAGES=" + ($engineTags -join ','))
Write-Output ("NEGATIVE_CONTROL_PASSED=" + $negativeControlPassed + " HITS=" + ($negHits -join ','))
Write-Output ("SCANNED_COUNT=" + $scannedImages.Count + " TOTAL_CANARY_HITS=" + $totalCanaryHits + " ALL_CLEAN=" + $report.allClean)

if (-not $report.allClean) {
  exit 1
}

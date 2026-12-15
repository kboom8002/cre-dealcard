param(
  [string]$PptxPath = "",
  [string]$OutDir = "",
  [string]$BatchJson = "",
  [int]$Width = 1920,
  [int]$Height = 1080
)

$ErrorActionPreference = "Stop"

$jobs = @()
if ($BatchJson -ne "" -and (Test-Path $BatchJson)) {
  $parsed = Get-Content -Raw -Encoding UTF8 $BatchJson | ConvertFrom-Json
  foreach ($item in $parsed) {
    $jobs += [PSCustomObject]@{
      pptxPath = [System.IO.Path]::GetFullPath($item.pptxPath)
      outDir   = [System.IO.Path]::GetFullPath($item.outDir)
    }
  }
} elseif ($PptxPath -ne "" -and $OutDir -ne "") {
  $jobs += [PSCustomObject]@{
    pptxPath = [System.IO.Path]::GetFullPath($PptxPath)
    outDir   = [System.IO.Path]::GetFullPath($OutDir)
  }
} else {
  Write-Error "Provide either -PptxPath and -OutDir, or -BatchJson."
  exit 2
}

$wasAlreadyRunning = [bool](Get-Process POWERPNT -ErrorAction SilentlyContinue)
$ppt = $null
try {
  $ppt = New-Object -ComObject PowerPoint.Application
  $ppt.DisplayAlerts = 1

  $results = @()
  foreach ($job in $jobs) {
    if (-not (Test-Path $job.pptxPath)) {
      throw "Missing PPTX file: $($job.pptxPath)"
    }
    New-Item -ItemType Directory -Force -Path $job.outDir | Out-Null

    $pdfTmp = Join-Path $job.outDir "_com_render.pdf"
    if (Test-Path $pdfTmp) { Remove-Item -Force $pdfTmp }

    $pres = $null
    $slideCount = 0
    try {
      # Open ReadWrite=0, WithWindow=msoTrue(-1) so DirectWrite loads embedded .fntdata fonts for SaveAs PDF
      $pres = $ppt.Presentations.Open($job.pptxPath, 0, 0, -1)
      $slideCount = $pres.Slides.Count
      $pres.SaveAs($pdfTmp, 32) # ppSaveAsPDF = 32
    } finally {
      if ($null -ne $pres) {
        try { $pres.Close() } catch {}
        try { [System.Runtime.Interopservices.Marshal]::ReleaseComObject($pres) | Out-Null } catch {}
      }
    }

    if (-not (Test-Path $pdfTmp)) {
      throw "PowerPoint COM SaveAs PDF failed for $($job.pptxPath)"
    }

    $pyTmp = Join-Path $job.outDir "_pdf_to_png.py"
    @'
import fitz, os, sys
doc = fitz.open(sys.argv[1])
out_dir = sys.argv[2]
target_w = int(sys.argv[3])
for i, page in enumerate(doc):
    rect = page.rect
    zoom = target_w / max(rect.width, 1.0)
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
    pix.save(os.path.join(out_dir, f"pptx-s{i+1:02d}.png"))
print(len(doc))
'@ | Set-Content -Path $pyTmp -Encoding UTF8
    $pyOut = & python $pyTmp $pdfTmp $job.outDir $Width
    Remove-Item -Force $pyTmp -ErrorAction SilentlyContinue
    $renderedCount = ($pyOut | Out-String).Trim()
    if ($LASTEXITCODE -ne 0) {
      throw "PyMuPDF PNG render failed for $pdfTmp"
    }
    Remove-Item -Force $pdfTmp -ErrorAction SilentlyContinue

    $results += [PSCustomObject]@{
      pptxPath   = $job.pptxPath
      outDir     = $job.outDir
      slideCount = $slideCount
      pngCount   = [int]$renderedCount
    }
  }

  $results | ConvertTo-Json -Depth 4
} finally {
  if ($null -ne $ppt) {
    $openCount = 0
    try { $openCount = $ppt.Presentations.Count } catch { $openCount = 1 }
    if (-not $wasAlreadyRunning -and $openCount -eq 0) {
      try { $ppt.Quit() } catch {}
    }
    try { [System.Runtime.Interopservices.Marshal]::ReleaseComObject($ppt) | Out-Null } catch {}
  }
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
}

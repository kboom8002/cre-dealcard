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
$pdfJobs = @()
try {
  $ppt = New-Object -ComObject PowerPoint.Application
  $ppt.DisplayAlerts = 1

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

    $pdfJobs += [PSCustomObject]@{
      pptxPath   = $job.pptxPath
      outDir     = $job.outDir
      pdfPath    = $pdfTmp
      slideCount = $slideCount
    }
  }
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

# Single Python process + ThreadPoolExecutor rasterization across all PDFs in the batch
$batchDir = if ($pdfJobs.Count -gt 0) { Split-Path -Parent $pdfJobs[0].outDir } else { $env:TEMP }
$pdfManifestTmp = Join-Path $batchDir "_com_pdf_raster_jobs.json"
$pyTmp = Join-Path $batchDir "_pdf_to_png_batch.py"

try {
  $pdfJobsJson = ConvertTo-Json -InputObject @($pdfJobs) -Depth 4
  [System.IO.File]::WriteAllText($pdfManifestTmp, $pdfJobsJson, [System.Text.UTF8Encoding]::new($false))
  @'
import concurrent.futures, fitz, json, os, sys

jobs_path = sys.argv[1]
target_w = int(sys.argv[2])
with open(jobs_path, "r", encoding="utf-8") as f:
    jobs = json.load(f)

def render_job(job):
    pdf_path = job["pdfPath"]
    out_dir = job["outDir"]
    doc = fitz.open(pdf_path)
    png_count = len(doc)
    for i, page in enumerate(doc):
        rect = page.rect
        zoom = target_w / max(rect.width, 1.0)
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
        pix.save(os.path.join(out_dir, f"pptx-s{i+1:02d}.png"))
    doc.close()
    try:
        os.remove(pdf_path)
    except OSError:
        pass
    return {
        "pptxPath": job["pptxPath"],
        "outDir": out_dir,
        "slideCount": int(job["slideCount"]),
        "pngCount": int(png_count),
    }

max_workers = min(4, max(1, len(jobs)))
with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
    results = list(pool.map(render_job, jobs))

print(json.dumps(results, ensure_ascii=False))
'@ | Set-Content -Path $pyTmp -Encoding UTF8

  $pyOut = & python $pyTmp $pdfManifestTmp $Width
  if ($LASTEXITCODE -ne 0) {
    throw "PyMuPDF batch PNG render failed for $pdfManifestTmp"
  }
  ($pyOut | Out-String).Trim()
} finally {
  Remove-Item -Force $pyTmp -ErrorAction SilentlyContinue
  Remove-Item -Force $pdfManifestTmp -ErrorAction SilentlyContinue
  foreach ($pj in $pdfJobs) {
    if (Test-Path $pj.pdfPath) { Remove-Item -Force $pj.pdfPath -ErrorAction SilentlyContinue }
  }
}

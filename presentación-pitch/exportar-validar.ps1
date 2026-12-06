param(
  [Parameter(Mandatory = $true)]
  [string]$Pptx,
  [string]$Pdf,
  [int]$ExpectedSlides = 6
)

$ErrorActionPreference = 'Stop'
$pptxFull = (Resolve-Path -LiteralPath $Pptx).Path
if (-not $Pdf) {
  $Pdf = [System.IO.Path]::ChangeExtension($pptxFull, '.pdf')
}
$pdfFull = [System.IO.Path]::GetFullPath($Pdf)

Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::OpenRead($pptxFull)
try {
  $names = @($archive.Entries | ForEach-Object { $_.FullName })
  foreach ($required in @('[Content_Types].xml', 'ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels')) {
    if ($names -notcontains $required) { throw "Falta parte requerida: $required" }
  }
  $slides = @($names | Where-Object { $_ -match '^ppt/slides/slide\d+\.xml$' })
  if ($slides.Count -eq 0) { throw 'El archivo no contiene diapositivas.' }
  if ($ExpectedSlides -gt 0 -and $slides.Count -ne $ExpectedSlides) {
    throw "Se esperaban $ExpectedSlides diapositivas y el PPTX contiene $($slides.Count)."
  }
  foreach ($entry in $archive.Entries | Where-Object { $_.FullName -match '\.xml$|\.rels$' }) {
    $stream = $entry.Open()
    try {
      $xml = [System.Xml.XmlReader]::Create($stream)
      try { while ($xml.Read()) { } } finally { $xml.Dispose() }
    } catch { throw "XML inválido en $($entry.FullName): $_" }
    finally { $stream.Dispose() }
  }
  $slideText = [System.Collections.Generic.List[string]]::new()
  foreach ($slideName in $slides) {
    $entry = $archive.GetEntry($slideName)
    $stream = $entry.Open()
    try {
      $xmlDoc = [System.Xml.XmlDocument]::new()
      $xmlDoc.Load($stream)
      $ns = [System.Xml.XmlNamespaceManager]::new($xmlDoc.NameTable)
      $ns.AddNamespace('a', 'http://schemas.openxmlformats.org/drawingml/2006/main')
      foreach ($node in $xmlDoc.SelectNodes('//a:t', $ns)) { $slideText.Add($node.InnerText) }
    } finally { $stream.Dispose() }
  }
  $joinedText = $slideText -join ' '
  if ([string]::IsNullOrWhiteSpace($joinedText)) { throw 'No se pudo extraer texto de las diapositivas.' }
  $placeholderPattern = '(?i)\b(TODO|TBD|POR_DEFINIR|LOREM IPSUM|REEMPLAZAR|INSERTAR TEXTO)\b'
  if ($joinedText -match $placeholderPattern) { throw "El deck conserva un placeholder visible: $($Matches[0])" }
  Write-Output "PPTX válido: $($slides.Count) diapositivas, XML parseable y texto extraíble; sin placeholders comunes."
} finally {
  $archive.Dispose()
}

$pdfDir = Split-Path -Parent $pdfFull
New-Item -ItemType Directory -Force -Path $pdfDir | Out-Null
$tempDir = Join-Path $pdfDir ('.export-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tempDir | Out-Null
$generatedPdf = Join-Path $tempDir ([System.IO.Path]::GetFileNameWithoutExtension($pptxFull) + '.pdf')
try {
  $soffice = Get-Command 'soffice' -ErrorAction SilentlyContinue
  if ($soffice) {
    $convert = & $soffice.Source --headless --convert-to pdf --outdir $tempDir $pptxFull 2>&1
    if ($LASTEXITCODE -ne 0) { throw "LibreOffice no pudo exportar el PDF: $convert" }
  } else {
    # Windows fallback: run installed PowerPoint without showing its window.
    $powerPoint = $null
    $presentation = $null
    try {
      $powerPoint = New-Object -ComObject PowerPoint.Application
      $presentation = $powerPoint.Presentations.Open($pptxFull, $true, $false, 0) # WithWindow = false
      $presentation.SaveAs($generatedPdf, 32) # ppSaveAsPDF
    } catch {
      throw "No hay LibreOffice y falló la exportación con PowerPoint COM: $_"
    } finally {
      if ($presentation) { $presentation.Close(); [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($presentation) }
      if ($powerPoint) { $powerPoint.Quit(); [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($powerPoint) }
    }
  }
  if (-not (Test-Path -LiteralPath $generatedPdf)) { throw "El exportador terminó sin generar el PDF: $generatedPdf" }
  Move-Item -LiteralPath $generatedPdf -Destination $pdfFull -Force
} finally {
  if (Test-Path -LiteralPath $generatedPdf) { Remove-Item -LiteralPath $generatedPdf -Force -ErrorAction SilentlyContinue }
  if (Test-Path -LiteralPath $tempDir) { Remove-Item -LiteralPath $tempDir -Force -ErrorAction SilentlyContinue }
}
Write-Output "PDF exportado: $pdfFull"
 $pdfinfo = Get-Command 'pdfinfo' -ErrorAction SilentlyContinue
if ($pdfinfo) {
  $metadata = & $pdfinfo.Source $pdfFull 2>&1
  $pageLine = @($metadata | Where-Object { $_ -match '^Pages:\s+(\d+)' } | Select-Object -First 1)
  if (-not $pageLine) { throw "pdfinfo no pudo leer el número de páginas: $metadata" }
  $pageCount = [int]([regex]::Match($pageLine[0], '^Pages:\s+(\d+)').Groups[1].Value)
  if ($ExpectedSlides -gt 0 -and $pageCount -ne $ExpectedSlides) {
    throw "El PDF contiene $pageCount páginas; se esperaban $ExpectedSlides."
  }
  Write-Output "PDF verificado: $pageCount página(s)."
} else {
  Write-Warning 'pdfinfo no está instalado; confirma manualmente que el PDF tenga el mismo número de páginas que el PPTX.'
}
Write-Output 'Revisión visual pendiente: abrir el PDF y comprobar cortes, legibilidad, contraste y elementos fuera de página.'

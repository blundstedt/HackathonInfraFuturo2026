param(
    [Parameter(Mandatory=$true)][ValidateSet("imagen","pdf")][string]$Tipo
)
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]

$metodos = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Length -eq 1 }
$operacion = $metodos | Where-Object { $_.IsGenericMethod -and $_.GetGenericArguments().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation' + [char]96 + '1' } | Select-Object -First 1
$accion = $metodos | Where-Object { !$_.IsGenericMethod -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
function Esperar-Resultado($tarea, [Type]$tipoResultado) {
    $trabajo = $operacion.MakeGenericMethod($tipoResultado).Invoke($null, @($tarea))
    $trabajo.Wait()
    return $trabajo.Result
}
function Esperar-Accion($tarea) {
    $trabajo = $accion.Invoke($null, @($tarea))
    $trabajo.Wait()
}

try {
    $idioma = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Where-Object { $_.LanguageTag -like 'es*' } | Select-Object -First 1
    if (!$idioma) { throw 'Falta el paquete OCR de español de Windows.' }
    $lector = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($idioma)
    $bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
    $memoria = [System.IO.MemoryStream]::new($bytes)
    $origen = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memoria)
    $ladoMaximo = [Math]::Min(2600, [Windows.Media.Ocr.OcrEngine]::MaxImageDimension)
    if ($Tipo -eq 'pdf') {
        $pdf = Esperar-Resultado ([Windows.Data.Pdf.PdfDocument]::LoadFromStreamAsync($origen)) ([Windows.Data.Pdf.PdfDocument])
        if ($pdf.PageCount -ne 1) { throw 'Se necesita una sola página legible.' }
        $pagina = $pdf.GetPage(0)
        $opciones = New-Object Windows.Data.Pdf.PdfPageRenderOptions
        $escala = [Math]::Min(1, $ladoMaximo / (2 * [Math]::Max($pagina.Size.Width, $pagina.Size.Height)))
        $opciones.DestinationWidth = [uint32]($pagina.Size.Width * $escala)
        $opciones.DestinationHeight = [uint32]($pagina.Size.Height * $escala)
        $flujo = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
        Esperar-Accion ($pagina.RenderToStreamAsync($flujo, $opciones))
        $flujo.Seek(0)
    } else {
        $flujo = $origen
    }
    $dec = Esperar-Resultado ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($flujo)) ([Windows.Graphics.Imaging.BitmapDecoder])
    if ([long]$dec.PixelWidth * [long]$dec.PixelHeight -gt 40000000) { throw 'Demasiados píxeles.' }
    $escala = [Math]::Min(1, $ladoMaximo / [Math]::Max($dec.PixelWidth, $dec.PixelHeight))
    $transformacion = New-Object Windows.Graphics.Imaging.BitmapTransform
    $transformacion.ScaledWidth = [uint32][Math]::Max(1, [Math]::Round($dec.PixelWidth * $escala))
    $transformacion.ScaledHeight = [uint32][Math]::Max(1, [Math]::Round($dec.PixelHeight * $escala))
    $solicitud = $dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Ignore, $transformacion, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)
    $imagen = Esperar-Resultado $solicitud ([Windows.Graphics.Imaging.SoftwareBitmap])
    $resultado = Esperar-Resultado ($lector.RecognizeAsync($imagen)) ([Windows.Media.Ocr.OcrResult])
    foreach ($linea in $resultado.Lines) { [Console]::WriteLine($linea.Text) }
} catch {
    # El documento puede contener datos privados. La salida de error es fija.
    [Console]::Error.WriteLine('No fue posible leer la liquidacion con el OCR de Windows.')
    exit 1
}

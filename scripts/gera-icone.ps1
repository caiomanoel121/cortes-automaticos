# Gera build/icon.ico a partir de logo.svg, usando o Edge do Windows.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$temp = Join-Path ([IO.Path]::GetTempPath()) ('icone-' + [guid]::NewGuid())
New-Item -ItemType Directory $temp | Out-Null
$svg = [IO.File]::ReadAllText("$root\logo.svg") -replace 'width="\d+" height="\d+">','width="512" height="512">'
[IO.File]::WriteAllText("$temp\i.html", "<body style='margin:0;overflow:hidden'>$svg")
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
Start-Process $edge -Wait -ArgumentList '--headless','--disable-gpu','--hide-scrollbars',"--user-data-dir=`"$temp\p`"",'--default-background-color=00000000','--window-size=512,512',"--screenshot=`"$temp\i.png`"","`"file:///$($temp -replace '\\','/')/i.html`""
Add-Type -AssemblyName System.Drawing
$source = [Drawing.Image]::FromFile("$temp\i.png")
$images = foreach ($size in 16,24,32,48,64,128,256) {
  $bitmap = New-Object Drawing.Bitmap $size,$size
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  $graphics.InterpolationMode = 'HighQualityBicubic'; $graphics.PixelOffsetMode = 'HighQuality'
  $graphics.DrawImage($source,0,0,$size,$size); $graphics.Dispose()
  $stream = New-Object IO.MemoryStream; $bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
  ,@($size,$stream.ToArray())
}
$source.Dispose()
$out = New-Object IO.BinaryWriter ([IO.File]::Create("$root\build\icon.ico"))
$out.Write([uint16]0); $out.Write([uint16]1); $out.Write([uint16]$images.Count)
$offset = 6 + 16 * $images.Count
foreach ($image in $images) {
  $side = [byte]($image[0] % 256)
  $out.Write($side); $out.Write($side); $out.Write([uint16]0); $out.Write([uint16]1); $out.Write([uint16]32)
  $out.Write([uint32]$image[1].Length); $out.Write([uint32]$offset); $offset += $image[1].Length
}
foreach ($image in $images) { $out.Write([byte[]]$image[1]) }
$out.Close()
"build\icon.ico pronto. Arquivos temporários em $temp"

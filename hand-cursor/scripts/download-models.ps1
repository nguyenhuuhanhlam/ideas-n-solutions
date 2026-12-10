<#
.SYNOPSIS
    Fetches the two MediaPipe ONNX hand models into models\ and verifies SHA256.
    OpenCV's ONNX conversions of Google MediaPipe models, Apache-2.0.
    The models are embedded into the exe at build time (include_bytes!).
#>
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$modelsDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'models'
New-Item -ItemType Directory -Force -Path $modelsDir | Out-Null

$files = @(
    @{ Name = 'palm.onnx'; Url = 'https://huggingface.co/opencv/palm_detection_mediapipe/resolve/main/palm_detection_mediapipe_2023feb.onnx'
       Sha256 = '78ff51c38496b7fc8b8ebdb6cc8c1abb02fa6c38427c6848254cdaba57fcce7c' }
    @{ Name = 'hand.onnx'; Url = 'https://huggingface.co/opencv/handpose_estimation_mediapipe/resolve/main/handpose_estimation_mediapipe_2023feb.onnx'
       Sha256 = 'db0898ae717b76b075d9bf563af315b29562e11f8df5027a1ef07b02bef6d81c' }
)

foreach ($f in $files) {
    $target = Join-Path $modelsDir $f.Name
    if ((Test-Path -LiteralPath $target) -and
        ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLower() -eq $f.Sha256)) {
        Write-Host "OK       $($f.Name) (present, SHA256 verified)"
        continue
    }
    Write-Host "GET      $($f.Name)"
    $tmp = "$target.download"
    try {
        Invoke-WebRequest -Uri $f.Url -OutFile $tmp -UseBasicParsing
        $hash = (Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash.ToLower()
        if ($hash -ne $f.Sha256) {
            Write-Host "FAILED   $($f.Name) SHA256 mismatch: got $hash"
            exit 1
        }
        Move-Item -LiteralPath $tmp -Destination $target -Force
        Write-Host "OK       $($f.Name) (downloaded, SHA256 verified)"
    }
    finally {
        if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force }
    }
}
Write-Host 'all models verified'

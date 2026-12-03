# Cai dat sign server carcabot/tiktok-signature (ban da kiem chung)
# Chay tu thu muc tiktoklive-events:  .\sign-server\setup.ps1
$ErrorActionPreference = "Stop"
$Commit = "28f16b3ad9bbec42beee4d15e24046a4205cf2f3"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Dest = Join-Path $Here "carcabot"

if (-not (Test-Path (Join-Path $Dest "server.mjs"))) {
    git clone https://github.com/carcabot/tiktok-signature.git $Dest
}
cd $Dest
git checkout $Commit
npm install

# Va /fetch: tra them data_b64 (base64) thay vi chi text - tranh hong
# du lieu protobuf nhi phan khi fetch qua browser cua signer.
node (Join-Path $Here "patch-fetch.mjs") $Dest
Write-Output "Xong. Kiem tra: chay 'node server.mjs' trong sign-server\carcabot roi mo http://127.0.0.1:8080/health"

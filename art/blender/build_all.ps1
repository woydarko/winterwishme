param([switch]$SkipOptimize)

$ErrorActionPreference = "Stop"
$BlenderExe = "C:/Program Files/Blender Foundation/Blender 5.1/blender.exe"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "../..")
$RawDir = Join-Path $env:TEMP "winterwishme-blender-raw"
$OutDir = Join-Path $RepoRoot "client/public/assets/models"

New-Item -ItemType Directory -Force $RawDir | Out-Null
New-Item -ItemType Directory -Force $OutDir | Out-Null

$Models = @(
  @{ Script = "table.py"; Out = "table.glb"; IsDir = $false },
  @{ Script = "cannon.py"; Out = "cannon.glb"; IsDir = $false },
  @{ Script = "mittens.py"; Out = "mittens.glb"; IsDir = $false },
  @{ Script = "santa.py"; Out = "santa.glb"; IsDir = $false },
  @{ Script = "items.py"; Out = ""; IsDir = $true }
)

foreach ($m in $Models) {
  $scriptPath = Join-Path $PSScriptRoot $m.Script
  $targetOut = if ($m.IsDir) { $RawDir } else { Join-Path $RawDir $m.Out }
  Write-Host "Building $($m.Script)..."
  & $BlenderExe --background --factory-startup --python-exit-code 1 --python $scriptPath -- --out $targetOut
  if ($LASTEXITCODE -ne 0) { throw "Blender failed on $($m.Script)" }
}

$RawFiles = Get-ChildItem $RawDir -Filter "*.glb"
foreach ($f in $RawFiles) {
  $dst = Join-Path $OutDir $f.Name
  if ($SkipOptimize) {
    Copy-Item $f.FullName $dst -Force
  } else {
    Write-Host "Optimizing $($f.Name)..."
    npx --yes @gltf-transform/cli optimize $f.FullName $dst --compress meshopt --texture-compress webp --simplify false --weld false --flatten false --join false --prune false --palette false
    if ($LASTEXITCODE -ne 0) {
      Write-Warning "gltf-transform failed for $($f.Name), falling back to raw meshopt or copy"
      npx --yes @gltf-transform/cli optimize $f.FullName $dst --compress meshopt
      if ($LASTEXITCODE -ne 0) { Copy-Item $f.FullName $dst -Force }
    }
  }
}

Write-Host "`nBuilt hero GLBs:"
Get-ChildItem $OutDir -Filter "*.glb" | Select-Object Name, @{N="KB";E={[math]::Round($_.Length/1024, 1)}} | Format-Table -AutoSize

Write-Host "Running mesh integrity validation (validate.py)..."
$ValidateScript = Join-Path $PSScriptRoot "validate.py"
& $BlenderExe --background --factory-startup --python-exit-code 1 --python $ValidateScript -- --dir $OutDir
if ($LASTEXITCODE -ne 0) { throw "GLB mesh validation failed!" }

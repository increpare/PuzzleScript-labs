$ErrorActionPreference = "Stop"

$IdfPath = "C:\esp\v6.0.2\esp-idf"
$IdfToolsPath = "C:\Espressif\tools"
$IdfPythonEnvPath = "C:\Espressif\tools\python\v6.0.2\venv"
$EimProfile = "C:\Espressif\tools\Microsoft.v6.0.2.PowerShell_profile.ps1"

if (-not (Test-Path $IdfPath)) {
    throw "ESP-IDF not found at $IdfPath"
}

if (-not (Test-Path (Join-Path $IdfPythonEnvPath "Scripts\python.exe"))) {
    throw "ESP-IDF Python environment not found at $IdfPythonEnvPath"
}

if (-not (Test-Path $EimProfile)) {
    throw "EIM PowerShell profile not found at $EimProfile"
}

$env:IDF_PATH = $IdfPath
$env:IDF_TOOLS_PATH = $IdfToolsPath
$env:IDF_PYTHON_ENV_PATH = $IdfPythonEnvPath
$env:GIT_CONFIG_COUNT = "1"
$env:GIT_CONFIG_KEY_0 = "safe.directory"
$env:GIT_CONFIG_VALUE_0 = $IdfPath.Replace('\', '/')

. $EimProfile

$env:Path = "C:\Program Files\Git\mingw64\bin;C:\Program Files\Git\usr\bin;$env:Path"
$env:IDF_CCACHE_ENABLE = "0"
$env:CCACHE_DISABLE = "1"
$env:CC = "C:\Espressif\tools\riscv32-esp-elf\esp-15.2.0_20251204\riscv32-esp-elf\bin\riscv32-esp-elf-gcc.exe"
$env:CXX = "C:\Espressif\tools\riscv32-esp-elf\esp-15.2.0_20251204\riscv32-esp-elf\bin\riscv32-esp-elf-g++.exe"
$env:ASM = $env:CC

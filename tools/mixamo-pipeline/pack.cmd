@echo off
setlocal
set "BLENDER=C:\Program Files\Blender Foundation\Blender 5.2\blender.exe"
if not exist "%BLENDER%" (
  echo [ERROR] Blender not found at "%BLENDER%". Please edit pack.cmd with your blender.exe path.
  exit /b 1
)
"%BLENDER%" --background --python "%~dp0pack_mixamo_to_glb.py"
echo.
echo Done! Restart or refresh WorldSandbox web client to preview.
pause

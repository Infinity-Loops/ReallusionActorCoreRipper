@echo off
if "%~1"=="" (
    echo Drag and drop a .json file onto this script.
    pause
    exit /b 1
)

node "%~dp0main.js" --fbx "%~1"

if errorlevel 1 (
    echo.
    echo Something went wrong. Check the output above.
)

pause

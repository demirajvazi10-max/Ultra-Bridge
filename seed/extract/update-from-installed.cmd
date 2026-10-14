@echo off
rem Refreshes seed\extracted from the JAWS and NVDA installed on this computer, then rebuilds
rem seed\seed.ndjson. Run it from the repository folder:
rem   seed\extract\update-from-installed.cmd
rem Give another JAWS version as the first argument if it is not 2026:
rem   seed\extract\update-from-installed.cmd 2027
rem Author: Demir Ajvazi
setlocal
set VER=%1
if "%VER%"=="" set VER=2026
set JAWS=C:\ProgramData\Freedom Scientific\JAWS\%VER%
set NVDA=C:\Program Files\NVDA\documentation
set HELP=%TEMP%\ultra-bridge-jaws-help

echo JAWS %VER% key map and keystroke manual...
node seed\extract\jaws-keymap.mjs "%JAWS%\Scripts\enu" %VER% "%JAWS%\Locale\enu\Manuals\Keystrokes.txt" || goto :failed

echo JAWS help keystroke tables...
if exist "%HELP%" rmdir /s /q "%HELP%"
hh.exe -decompile "%HELP%" "%JAWS%\Locale\enu\Help\JFW.chm"
node seed\extract\jaws-help.mjs "%HELP%" %VER% || goto :failed

echo NVDA Commands Quick Reference, Serbian names first, then English...
node seed\extract\nvda-commands.mjs "%NVDA%\sr\keyCommands.html" sr || goto :failed
node seed\extract\nvda-commands.mjs "%NVDA%\en\keyCommands.html" en seed\extracted\nvda.sr.json || goto :failed

echo Building seed.ndjson...
node seed\build-seed.mjs || goto :failed
echo Done. Check seed\build-report.txt for keys that changed since the last build.
exit /b 0

:failed
echo Something failed. The message above says which step.
exit /b 1

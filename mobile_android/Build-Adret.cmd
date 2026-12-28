@echo off
setlocal
cd /d "%~dp0"
if not defined JAVA_HOME if exist "%ProgramFiles%\Java\jdk-17\bin\java.exe" set "JAVA_HOME=%ProgramFiles%\Java\jdk-17"
if not defined ANDROID_HOME set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
call gradlew.bat :app:assembleDebug
if errorlevel 1 (
  echo Build failed. Check SDK 35 and access to Google Maven and Maven Central.
  pause
  exit /b 1
)
echo Built %CD%\app\build\outputs\apk\debug\app-debug.apk
pause

#!/usr/bin/env bash
# Startet die Testversion im Emulator, macht Bilder und prüft, dass sie nicht abstürzt
set -euo pipefail
app=io.github.leiti2406.gruppenkasse
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n "$app/.MainActivity"
sleep 25
adb exec-out screencap -p > bild-android.png
adb shell pidof "$app"
adb shell cmd uimode night yes
sleep 5
adb exec-out screencap -p > bild-android-dunkel.png
adb shell input keyevent KEYCODE_BACK
sleep 2
# Die Zurück-Taste verlässt die App vom Startbildschirm aus
! adb shell dumpsys activity activities | grep -E 'ResumedActivity' | grep -q "$app"

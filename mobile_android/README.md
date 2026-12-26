# Apex for Android

The phone companion to [Apex](../README.md). Needs Android 8 or newer.

<p>
  <img src="../docs/screenshots/phone-today.webp" width="240" alt="Today">
  <img src="../docs/screenshots/phone-tasks.webp" width="240" alt="Tasks">
  <img src="../docs/screenshots/phone-focus.webp" width="240" alt="Focus">
</p>

- **Today**: the plan from your PC, upcoming contests and alarms that ring through battery saving.
- **Tasks and Notes**: add, edit and tick off. They open with the last synced data when you are offline.
- **Journal**: write or record an entry. Past entries need your PIN.
- **Activity**: focus blocks, screen time by app with daily limits, points and streaks.

## Build and install

You need JDK 17, the Android SDK (platform 35) and a phone with USB debugging on.

```powershell
cd mobile_android
.\gradlew.bat assembleDebug
```

Copy `app/build/outputs/apk/debug/app-debug.apk` to the phone, or run this from the repository root:

```powershell
npm run mobile:install:build
```

The script finds `adb` in `PATH`, `ANDROID_HOME` or the default SDK folder. You can also open `mobile_android/` in Android Studio.

## Connect it to your PC

**Same Wi-Fi, no server.** On the PC open **Settings > Phone** and press **Show code**. On the phone open **Settings > Same Wi-Fi link** and enter the code.

**Anywhere.** Run the [sync server](../sync_api/README.md). On the PC press **Add a phone** in **Settings > Phone**. On the phone tap **Scan the QR code**.

## Permissions

The app asks for each one when a feature needs it. All are optional.

| Permission | Used for |
|---|---|
| Usage access | Screen time and daily limits |
| Notifications, exact alarms, full screen | Alarms and reminders |
| Display over other apps | Covering a distracting app during focus |
| Camera | Scanning the pairing code |
| Microphone | Voice notes in the journal |
| Call history | Only if you share it with the private chat on your PC |

Screen time is sent only to your own PC or server. **Settings** can stop sharing it or hide app names.

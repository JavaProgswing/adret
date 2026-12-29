# Adret for Android

The phone app of [Adret](../README.md). It works on its own or linked to your PC. Needs Android 8 or newer.

<p>
  <img src="../docs/screenshots/phone-today.webp" width="240" alt="Today">
  <img src="../docs/screenshots/phone-tasks.webp" width="240" alt="Tasks">
  <img src="../docs/screenshots/phone-focus.webp" width="240" alt="Focus">
</p>

- **Today**: the plan from your PC, upcoming contests and alarms that ring through battery saving.
- **Tasks**: lists, steps, repeats, reminders and finished tasks. Hold one to change several at once.
- **Notes**: write on the phone, and read, edit and ask the notes on your PC.
- **Journal**: write or record an entry. Past entries need your PIN, and those on your PC its passcode. **Talk it through** is a private chat, answered by the model on a linked PC.
- **Activity**: focus blocks, past days, time you forgot to track, screen time with daily limits, points and streaks.
- **Fitness and weather**: steps, sleep and heart rate from Health Connect (Android 14 or newer) with alerts you choose, and the sky outside in the picture on Today.

Changes made offline are kept and sent when the connection returns.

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

**Nearby, no server.** The same Wi-Fi, a hotspot or USB tethering is enough. On the PC open **Settings > Phone** and show the code. On the phone scan it on the first screen or in **Settings > Desktop**, or type the six digits. Tasks, notes and sessions already on the phone move to the PC.

**Anywhere.** Run the [sync server](../sync_api/README.md). On the PC press **Add a phone** in **Settings > Phone**. On the phone tap **Scan the QR code**. The phone then reaches the PC from any network while Adret is open there.

If notes, the journal or past days say the PC is out of reach, open Adret on the PC and press **Try again**. **Settings > Run in the background** keeps alarms and sync going when the phone saves battery.

## Permissions

The app asks for each one when a feature needs it. All are optional.

| Permission | Used for |
|---|---|
| Usage access | Screen time and daily limits |
| Notifications, exact alarms, full screen | Alarms and reminders |
| Display over other apps | Covering a distracting app during focus |
| Camera | Scanning the code on your PC |
| Microphone | Voice notes in the journal |
| Call history | Only if you share it with your PC, for **Talk it through** |

Screen time is sent only to your own PC or server. **Settings** can stop sharing it or hide app names.

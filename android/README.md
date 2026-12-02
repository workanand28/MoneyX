# Android app

A small app that opens MoneyX in Chrome. Build `dist/MoneyX.apk` with:

    powershell -ExecutionPolicy Bypass -File android/build.ps1

Until MoneyX is deployed it loads from a computer over USB. Start the server without
`-H 127.0.0.1` (that address breaks every signed-in page), then link the phone:

    pnpm build:pwa
    pnpm start
    adb reverse tcp:3000 tcp:3000

Keep `moneyx-debug.keystore`: updates must be signed with the same key.

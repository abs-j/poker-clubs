# iOS app (Capacitor shell)

A thin iOS wrapper that loads https://pokerclubs.abhayjhade.com/dashboard in a WKWebView (`capacitor.config.json`).
`www/index.html` is only the offline fallback. Swift Package Manager, no CocoaPods.

## Run on a plugged-in iPhone (no simulator needed)

```sh
fnm use 24 && npm install && npx cap sync ios && npx cap open ios
```

In Xcode: App target > Signing & Capabilities > Team = your Apple ID. Pick the iPhone as the run destination, press Run.
On the phone: Settings > Privacy & Security > Developer Mode on; after the first install trust the developer under
Settings > General > VPN & Device Management. A free Apple ID build expires after 7 days.

## Before App Store review

- Google sign-in must not run inside the WebView (Google blocks it): use ASWebAuthenticationSession.
- Sign in with Apple is required because Google sign-in is offered (guideline 4.8).
- Add some native value (push, haptics, share sheet) to pass guideline 4.2.
- Replace the upscaled 1024px icon with a real 1024px export.

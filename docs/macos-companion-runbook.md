# macOS Companion Runbook

This runbook covers the macOS 26 native `BestInputCompanion.app` used to prototype the Flow Bar visuals and candidate display path.

For the production no-focus-loss typing experience, the primary path is `BestInputIME` with InputMethodKit. The companion must not become the raw-input owner because focusing its window moves keyboard focus away from the target app.

## Build

```bash
./scripts/build-flow-companion-app.sh
```

The script prefers a local `Apple Development:` code-signing identity and falls back to ad-hoc signing only when no development identity is available. A stable development signature is important because macOS privacy permissions are tied to the signed app identity.

To override the signing identity:

```bash
BEST_INPUT_COMPANION_SIGN_IDENTITY="Apple Development: Example (TEAMID)" ./scripts/build-flow-companion-app.sh
```

Build the native InputMethodKit app:

```bash
./scripts/build-best-input-ime-app.sh
```

Install the Flow Bar companion for the current user so the IME can launch it by bundle identifier:

```bash
./scripts/install-flow-companion-app.sh
```

The installer copies the signed app to:

```text
~/Applications/BestInputCompanion.app
```

Install the IME for the current user:

```bash
./scripts/install-best-input-ime.sh
```

The installer copies the signed app to:

```text
~/Library/Input Methods/BestInputIME.app
```

The installer also registers and enables both the parent input method and the visible input mode:

```text
com.bestinput.inputmethod.bestinput
com.bestinput.inputmethod.bestinput.BestInput
```

The installer uses `TISRegisterInputSource` and updates `com.apple.HIToolbox` `AppleEnabledInputSources`. On macOS 26, `TISEnableInputSource` can return success before the current login session reports the source as enabled, so a logout/reboot may still be needed before the source can be selected.

To install and immediately switch to Best Input for testing:

```bash
BEST_INPUT_IME_SELECT=1 ./scripts/install-best-input-ime.sh
```

If macOS keeps an older input source registration or the source still cannot be selected, open **System Settings -> Keyboard -> Input Sources** to confirm **Best Input** is enabled, then log out and back in or reboot before testing.

Check registration state:

```bash
./scripts/diagnose-best-input-ime.sh
```

Probe whether macOS can switch to Best Input through the Text Input Sources API, then restore the previous input source:

```bash
./scripts/diagnose-best-input-ime.sh --probe-select
```

`--probe-select` exits non-zero if macOS reports the source as registered/selectable but still rejects `TISSelectInputSource`. On macOS 26 this has been observed as `probeSelectStatus=-50` until the input source session is refreshed.

To switch to **Best Input** and leave it selected for manual testing:

```bash
./scripts/select-best-input-ime.sh
```

Refresh the current login session's text input agents, then run the select probe:

```bash
./scripts/refresh-best-input-ime-session.sh
```

If this still reports `probeSelectStatus=-50`, confirm **Best Input** in **System Settings -> Keyboard -> Input Sources**, then log out and back in or reboot before running the probe again.

Run the native IME real-app acceptance gate:

```bash
./scripts/verify-native-ime-e2e.sh
```

This installs both native apps, verifies the signed IME registration state, and stops before manual TextEdit/Chrome/Visual Studio Code acceptance if the current login session still cannot switch to Best Input.

When debugging the focused app's active input source, keep **Best Input** selected after the TextEdit smoke script exits:

```bash
BEST_INPUT_KEEP_SOURCE=1 ./scripts/verify-native-ime-textedit.sh
```

The input menu's checkmark is the active input source. A blue highlighted menu row only means the row is currently hovered or selected in the menu.

## Permission Model

### Production IME Path

The no-focus-loss path is `BestInputIME`:

- the target app keeps keyboard focus
- macOS sends keystrokes to the active input method
- raw input stays as marked text in the target text field
- accepted candidates commit through `IMKTextInput.insertText`
- Flow Bar consumes `FlowBarSnapshot` from the IME through distributed notifications and must not own keyboard input

This path should not require **Input Monitoring** or **Accessibility** for normal text composition.

The IME publishes candidate display updates with:

- notification name: `com.bestinput.flowbar.snapshot`
- clear notification name: `com.bestinput.flowbar.clear`
- userInfo key: `payload`
- payload: JSON encoded `rawInput`, `candidates`, `selectedCandidateIndex`, and `requiresInputFocus`

`requiresInputFocus` must be `false` for the normal production path. If it becomes `true`, that is a product regression because the Flow Bar would be asking to own keyboard input.

### Companion Prototype Path

The companion's default presentation is non-activating candidate display. It should not become key, activate the app, or accept raw keyboard input.

Enable **System Settings -> Privacy & Security -> Accessibility -> BestInputCompanion** only when testing the companion overlay's legacy AX commit fallback.

The companion uses Accessibility to:

- read the active text target before showing Flow Bar
- find the target text area when `AXFocusedUIElement` is unavailable
- insert the accepted candidate with AX selected text

The companion does **not** require **Input Monitoring** unless it is changed into a global key-capture app that watches keystrokes while another app remains active. That is not the preferred product architecture.

## Local Verification

Start the engine:

```bash
python -m best_input_method serve
```

Verify decode:

```bash
curl -sS -X POST http://127.0.0.1:8765/decode \
  -H 'Content-Type: application/json' \
  -d '{"raw":"wozaixie code review"}'
```

Run the companion prototype with a prefilled raw input:

```bash
open -g -n .release/BestInputCompanion.app --args --legacy-raw-capture --show-on-launch --raw-input "wozaixie code review"
```

With TextEdit focused before launch, pressing Enter in Flow Bar should insert:

```text
我在写 code review
```

If Flow Bar shows `AX REQUIRED`, the currently signed app bundle has not been granted Accessibility permission.

Verify the no-focus-loss candidate display bridge without installing the IME:

```bash
open -g -n .release/BestInputCompanion.app
swift -e 'import Foundation; let payload = #"{"rawInput":"wozaixie","candidates":[{"index":1,"text":"我在写","detail":"local 10.0"},{"index":2,"text":"我在写 code review","detail":"local 8.0"}],"selectedCandidateIndex":1,"requiresInputFocus":false}"#; DistributedNotificationCenter.default().postNotificationName(Notification.Name("com.bestinput.flowbar.snapshot"), object: nil, userInfo: ["payload": payload], deliverImmediately: true); RunLoop.current.run(until: Date().addingTimeInterval(0.2))'
```

The Flow Bar should appear without activating the companion app or moving keyboard focus away from the current text field.

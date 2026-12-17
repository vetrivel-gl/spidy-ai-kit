# Mobile testing lens (Appium, Detox, Espresso, XCUITest, Maestro)

Read when `meta.primaryKind` is **`mobile-testing`** or `meta.surfaces` contains **`mobile-tests`**. Also apply the tool-neutral rules in [ui-testing.md](ui-testing.md) (genuine asserts, isolation, cleanup, no soft-pass). Do not apply browser-only rules (`page.route`, storage state, `networkidle`).

| Id     | Gate        | Check                    | Flag when                                                                                                                            | Scan                      |
| ------ | ----------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| MOB-1a | Mandatory   | No fixed sleeps          | `Thread.sleep`, `time.sleep`, `driver.pause`, `waitFor(ms)` instead of waiting for an element / state.                               | `thread-sleep`            |
| MOB-1b | Mandatory   | Session always ends      | No `driver.quit()` / `deleteSession` in teardown; apps left installed / logged in between runs when the suite assumes a clean state. | `driver-not-quit`         |
| MOB-1c | Mandatory   | Capabilities from config | Device name, UDID, platform version, app path, cloud credentials (BrowserStack / Sauce / LambdaTest keys) hardcoded in tests.        | `hardcoded-credential`    |
| MOB-1d | Recommended | Locator strategy         | XPath first instead of accessibility id / resource-id / test id; text locators that break on another language.                       | `selenium-absolute-xpath` |
| MOB-1e | Recommended | Platform parity          | Android-only locators / gestures in a test that claims both platforms; no `if platform` guard.                                       | —                         |
| MOB-1f | Recommended | Gestures                 | Coordinate-based taps / swipes (break on another screen size) instead of element-based actions.                                      | —                         |
| MOB-1g | Recommended | App state                | Permissions, onboarding, keyboard and system dialogs not handled, so the test only passes on a prepared device.                      | —                         |
| MOB-1h | Recommended | Parallel devices         | Tests share one account / device / port (`systemPort`, `wdaLocalPort`) in parallel runs.                                             | —                         |
| MOB-1i | Optional    | Evidence                 | No screenshot / video / device log on failure.                                                                                       | —                         |

## Do not invent

- Web locator or cookie advice in a native-app suite.

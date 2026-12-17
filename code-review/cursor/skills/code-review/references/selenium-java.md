# Selenium / TestNG / JUnit / BDD lens

Read when the scan detects **Selenium** (Java, Python, C#, JS), TestNG / JUnit UI suites, or Cucumber / Gherkin (`meta.techStack.testTools`, `meta.stacks`). Use it together with the tool-neutral rules in [ui-testing.md](ui-testing.md) (assertions, isolation, data cleanup, role fixtures, no soft-pass). Translate Playwright examples there to the Selenium equivalent. Do **not** apply Playwright-only APIs (`page.route`, `storageState`, `networkidle`).

## 1. Waits and synchronisation

| Id     | Gate        | Check                | Flag when                                                                                                                                                   | Scan                     |
| ------ | ----------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| SEL-W1 | Mandatory   | No fixed sleeps      | `Thread.sleep`, `TimeUnit.*.sleep`, `time.sleep`, `Task.Delay` used to wait for the UI.                                                                     | `thread-sleep`           |
| SEL-W2 | Mandatory   | Explicit waits only  | `implicitlyWait` set (it multiplies with explicit waits), or implicit + explicit mixed.                                                                     | `selenium-implicit-wait` |
| SEL-W3 | Recommended | Right condition      | Waiting for presence when the action needs `elementToBeClickable` / visibility; catching `StaleElementReferenceException` in a loop instead of re-locating. | —                        |
| SEL-W4 | Recommended | Timeouts from config | Wait / page-load timeouts hardcoded in tests instead of one config value.                                                                                   | —                        |

## 2. Driver lifecycle

| Id     | Gate        | Check                               | Flag when                                                                                                                                                      | Scan                                        |
| ------ | ----------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| SEL-D1 | Mandatory   | Driver always quits                 | No `driver.quit()` in `@AfterMethod(alwaysRun = true)` / `@AfterEach` / `finally`; `driver.close()` used instead of `quit()`.                                  | `driver-not-quit`                           |
| SEL-D2 | Mandatory   | No committed drivers or local paths | `chromedriver.exe` / `geckodriver` in git, `webdriver.chrome.driver` set to a local path, `C:\Users\…` paths. Use Selenium Manager (4.6+) or WebDriverManager. | `committed-binary`, `hardcoded-driver-path` |
| SEL-D3 | Mandatory   | Thread-safe parallel runs           | A `static WebDriver` shared across parallel TestNG threads; use `ThreadLocal<WebDriver>` or one driver per test instance.                                      | —                                           |
| SEL-D4 | Recommended | Browser / grid from config          | Browser, headless, grid URL and capabilities hardcoded instead of read from config / system properties.                                                        | —                                           |

## 3. Locators and page objects

| Id     | Gate        | Check                      | Flag when                                                                                                                                                           | Scan                      |
| ------ | ----------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| SEL-L1 | Recommended | Stable locators            | Absolute XPath (`/html/body/…`), index chains (`//div[3]/span[2]`), generated class names. Prefer id, `data-test` attributes, accessible names, short relative CSS. | `selenium-absolute-xpath` |
| SEL-L2 | Mandatory   | Page objects hold locators | `driver.findElement(By…)` in test classes; assertions inside page objects.                                                                                          | —                         |
| SEL-L3 | Recommended | No PageFactory stale traps | `@FindBy` fields cached across navigation; `PageFactory.initElements` called once for many pages.                                                                   | —                         |

## 4. Assertions and results

| Id     | Gate        | Check                  | Flag when                                                                                                                                                | Scan                   |
| ------ | ----------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| SEL-A1 | Mandatory   | Failures fail          | `catch (Exception / AssertionError e) { e.printStackTrace(); }`; `SoftAssert` without `assertAll()`; a `try/catch` that turns a failure into a log line. | `testng-assert-in-try` |
| SEL-A2 | Mandatory   | Assert the outcome     | `assertTrue(true)`, `assertNotNull(driver)`, checking only that a page loaded after an action that should change data.                                   | `tautology-*`          |
| SEL-A3 | Recommended | Messages               | Assertions with no message, so the report cannot say what failed.                                                                                        | —                      |
| SEL-A4 | Recommended | Screenshots on failure | No listener / hook that captures a screenshot and page source on failure.                                                                                | —                      |

## 5. Suites, data and configuration

| Id     | Gate        | Check                     | Flag when                                                                                                                                                  |
| ------ | ----------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEL-S1 | Mandatory   | No secrets in suite files | Credentials in `testng.xml`, `.properties`, Excel / CSV test data committed to git. Read them from env / secret store.                                     |
| SEL-S2 | Mandatory   | Independent tests         | `dependsOnMethods` chains for data setup, `priority` used to force order, tests reading data another test created.                                         |
| SEL-S3 | Recommended | Data-driven done right    | `@DataProvider` / Excel readers that swallow read errors; test data with dates that expire.                                                                |
| SEL-S4 | Recommended | Retry analyzers           | `IRetryAnalyzer` retrying every failure (hides real bugs); retries must be bounded and reported.                                                           |
| SEL-S5 | Recommended | Suite XML                 | Huge copy-paste suite files instead of groups / parameters; `parallel` / `thread-count` changed without a reason.                                          |
| SEL-S6 | Recommended | Build                     | Selenium / TestNG versions pinned in `pom.xml` / `build.gradle`; Surefire / Failsafe configured so failures fail the build (`testFailureIgnore` not true). |

## 6. BDD (Cucumber / Gherkin / SpecFlow / behave)

| Id     | Gate        | Check                     | Flag when                                                                                                     |
| ------ | ----------- | ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| BDD-1a | Recommended | Behaviour language        | Steps describe clicks and selectors ("click the button with id x") instead of behaviour ("submit the order"). |
| BDD-1b | Recommended | Given / When / Then order | Several `When`s, assertions in `Given`, missing `Then`.                                                       |
| BDD-1c | Recommended | Reuse                     | A new step duplicates an existing step with different wording; regex steps too greedy.                        |
| BDD-1d | Mandatory   | Steps assert              | A `Then` step implementation with no assertion.                                                               |
| BDD-1e | Recommended | Tags and hooks            | `@ignore` / `@wip` committed on runnable scenarios; hooks that share state through static fields.             |

## Do not invent

- Playwright locator priorities or `page.route` advice on a Selenium suite.
- Spring / backend findings on a Maven project that is only a test suite.

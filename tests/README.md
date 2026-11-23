# Security regression checks

These checks use synthetic data, an in-memory Worker environment, and jsdom. They do not write to Supabase, D1 or R2 and do not access the live website.

Requires Node.js 24.15 or newer. Install the test-only DOM dependency outside the project, then run from the project root in PowerShell:

```powershell
npm.cmd install --prefix "$env:USERPROFILE\.codex\security-tools\tma" --no-save --package-lock=false --ignore-scripts jsdom@30.1.3 acorn@8.19.0 postcss@8.5.32
node --test tests/security.test.cjs tests/cleanup.test.cjs
```

Alternatively set `TMA_SECURITY_TEST_MODULES` to a directory containing an installed `jsdom` package. No test dependency is shipped with the website.

The cleanup checks also use Acorn and PostCSS to load the actual application functions and validate CSS. They cover course-to-lesson matching, cache reuse, student rendering, history dates and persisted sidebar state.

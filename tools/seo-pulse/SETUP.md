# seo_pulse setup (Windows, free, ~30 min once)

Secrets live in `%USERPROFILE%\.seo_pulse\` (NOT in a Google-Drive-synced folder, never committed to git).

## 1. Install Python and the tools
1. Install Python 3.10+ from python.org (tick "Add python.exe to PATH").
2. Put the `seo_pulse` folder somewhere local, e.g. `%USERPROFILE%\seo_pulse\`.
3. In PowerShell: `cd %USERPROFILE%\seo_pulse` then `pip install -r requirements.txt`.

## 2. Google Cloud project + APIs (free)
1. Go to console.cloud.google.com, sign in, create a project named `seo-pulse`.
2. APIs & Services -> Library: enable **Google Search Console API**. Optional (for lead counts): **Google Analytics Data API**.

## 3. Service account + key
1. IAM & Admin -> Service Accounts -> Create (name `seo-pulse`). No roles needed.
2. Open it -> Keys -> Add key -> JSON. Save the file as `%USERPROFILE%\.seo_pulse\service_account.json`.
3. Copy the service account's email (looks like `seo-pulse@seo-pulse-123.iam.gserviceaccount.com`).

## 4. Give the service account read access
- **Search Console:** search.google.com/search-console -> property `example.com` -> Settings -> Users and permissions -> Add user -> paste the email -> permission **Restricted**. (For a Domain property, add it on that property.)
- **GA4 (optional):** Admin -> Property access management -> + -> paste email -> **Viewer**. Then put the numeric Property ID (Admin -> Property details, NOT `G-82X9DH0GV9`) into `ga4_property_id` in config.

## 5. Bing Webmaster API key
bing.com/webmasters -> Settings (gear) -> API access -> Generate API key. Store it as a user environment variable:
`setx BING_WEBMASTER_API_KEY "paste-key-here"` (open a new PowerShell afterwards).

## 6. PageSpeed key (optional)
Works without a key at low volume, but shared IPs can hit 429. Free key: Cloud console -> enable **PageSpeed Insights API** -> Credentials -> Create API key.
`setx PAGESPEED_API_KEY "paste-key-here"`

## 7. Config
Copy `config.example.yaml` to `config.yaml` (same folder) or `%USERPROFILE%\.seo_pulse\config.yaml`; check the paths and `brand_terms`. Add more sites by adding entries under `sites:`.

## 8. Run
```
python seo_pulse.py --site example.com --dry-run            # no network, sample data - confirms install
python seo_pulse.py --site example.com --mode weekly
python seo_pulse.py --site example.com --mode monthly
python seo_pulse.py --site example.com --mode monthly --only robots,crawl   # run chosen sources only
```
Output: `<output_dir>\<site>\<date>_<mode>\` with `summary.md`, CSVs, and `weekly_log_row.json` (paste into the Weekly Log).
Any source without credentials prints `[SKIP]` and the rest still runs. GSC data lags ~3 days; the window ends at today minus 3.

## 9. Schedule weekly (Task Scheduler)
1. Task Scheduler -> Create Basic Task -> name "seo_pulse weekly" -> Weekly, Monday 07:00.
2. Action: Start a program. Program: `python` (or the full path from `where python`). Arguments: `seo_pulse.py --site example.com --mode weekly`. Start in: `%USERPROFILE%\seo_pulse`.
3. Monthly: duplicate the task, trigger "Monthly, day 1", with `--mode monthly`.
4. Tick "Run whether user is logged on or not" only if environment variables were set with `setx` (they are per-user, so keep "only when logged on" if unsure).

## Notes
- CTR-vs-position benchmarks are approximate industry averages; treat the "estimated extra clicks" as a ranking aid.
- URL Inspection runs only in monthly mode (Google quota ~2000/day per property; capped at 20 key pages).
- Bing API method names/shape can change; failures are reported, not fatal.

# seo-pulse (site-kit tool)

Deterministic SEO data pull (Search Console, Bing, PageSpeed, crawl checks) that writes a per-site history; the weekly SEO session reads only its pass/fail line.

This folder holds the code only (PT T17, D4). The run folder keeps what must not be in a repo: `config.yaml`, `service_account.json`, the schedule `.bat` and `.ps1` files, `run_log.txt` and each site's output folder. Setup: `SETUP.md`; start from `config.example.yaml`.

Tests: `python -m pytest test_seo_pulse.py` (or run the file). `seo_pulse.py` and `pulse_history.py` are byte-identical to the run folder copies at commit time.

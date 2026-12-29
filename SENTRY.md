# Workflow monitoring

Enable each process independently. No DSN means no network activity. Keep DSNs in the deployment environment. Use a project's **Client Keys (DSN)** from Sentry, never an account token. Leave the existing Content Security Policies in place.

| Runtime | Sentry project | Configuration |
| --- | --- | --- |
| Portal Worker | workflow-portal | SENTRY_DSN in the portal deployment |
| Console Worker | workflow-console | SENTRY_DSN in the console deployment |
| SDK command line | workflow-python-sdk | PIDAILEY_SDK_SENTRY_DSN on opt-in machines |
| Video and generic controller commands | workflow-pipelines | PIDAILEY_PIPELINE_SENTRY_DSN in the runner |

Deploy each Worker with its own worker/monitoring.js module. Include sdk/src/pidailey_workflow/monitoring.py in partial controller checkouts that opt in. Reinstall the SDK from source to use the CLI changes before the next package release. Library imports do not install process-wide hooks.

## Sampling and privacy

Worker requests use SENTRY_TRACE_RATE. Python processes use PIDAILEY_SENTRY_TRACE_RATE. The default 0.01 samples about one successful operation in 100. Set 0 for errors only or 1 for a brief staging test. Unset the DSN to disable both. Use a separate DSN for a new deployment. Each new application needs its own integration.

A Worker reports HTTP 5xx responses and uncaught request exceptions. Other responses are eligible for request timing. CLI commands report nonzero returns except cancellation, and unexpected exceptions. Expected command rejections that return a failure code may also appear as issues. Successful command timing includes interactive input time. Neither scheduled jobs nor in-page JavaScript are instrumented here.

The lightweight Sentry envelope senders avoid external dependencies and automatic collection of request data. Reports use fixed operation names, coarse route groups, status, optional line numbers, and timing. They omit exception text, arguments, raw paths, query strings, account details, headers, and payloads. Sentry receives network metadata from the sender. No session replay, log forwarding, profiling, cross-service propagation, or paid integrations.

Delivery is best effort. Worker sends use waitUntil. Python sends once with a one-second socket timeout and no retries. Offline events can be lost. Check usage across the organization and reduce sampling if needed.

## Check a deployment

Run `node --test tests/monitoring.mjs` and `python3 tests/test_sentry_monitoring.py`. These tests mock ingestion. In staging, temporarily set the rate to 1, request a page or run the version command and check the project's Traces view. Restore 0.01. Test errors in an isolated staging environment only.

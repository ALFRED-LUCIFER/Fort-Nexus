# NEXUS

A private command center that runs on your home machine. It runs coding agents on GitHub issues, repairs their own failures against your tests, and opens draft PRs only after you approve the exact change. You reach it from a browser at the office or on your phone.

NEXUS is being reshaped into the **NEXUS Software Factory**. What was removed and what the Factory builds on: [`docs/factory-cleanup.md`](docs/factory-cleanup.md).

- How to run it locally and the current state: [`docs/handoff.md`](docs/handoff.md)
- The source of truth for scope and rules: [`docs/PRD.md`](docs/PRD.md) (pre-Factory; see the cleanup note)
- Setup runbooks: [`docs/runbooks/`](docs/runbooks/)

## Where an issue runs

Every GitHub issue of a repository bound to a Dev project shows up in the repository drawer. **Start run** runs it on the home runner (needs `~/.nexus/ai.json` and a paired runner, [`docs/runbooks/ai-provider.md`](docs/runbooks/ai-provider.md)) in a sandbox on this machine. The agent repairs its own failures (up to 3 rounds, each ending in NEXUS's own test run) and nothing is pushed unless the tests passed. You approve the exact change before NEXUS pushes and opens a draft PR; a stuck run takes feedback or Keep fixing.

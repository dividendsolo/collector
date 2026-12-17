# Contributing to Collector

## Step one: the CLA

Before you write or send code, read [CLA.md](CLA.md). It lets the maintainer relicense contributions, including in a paid version, while you keep your copyright.

To accept, comment this exact sentence on your pull request:

I have read the CLA and I agree.

The pull request check records your acceptance in [.github/cla/signatures.json](.github/cla/signatures.json). Later pull requests from the same account pass without asking again.

## Checks

Run these in the repository root before you open a pull request:

```bash
bun run typecheck
bun run lint
bun run test
```

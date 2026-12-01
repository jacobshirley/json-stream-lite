# Contributing

## Getting Started

```bash
# Clone and install
git clone https://github.com/jacobshirley/json-stream-lite.git
cd json-stream-lite
pnpm install
```

## Development

```bash
pnpm compile      # Build the project
pnpm test         # Run tests
pnpm format       # Format code
```

## Commit Convention

Use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat:` New features
- `fix:` Bug fixes
- `docs:` Documentation
- `test:` Tests
- `refactor:` Refactoring
- `chore:` Maintenance
- `ci:` Continuous integration changes
- `bump:` Version bumps
- `perf:` Performance improvements
- `security:` Security fixes
- `release:` Release-related changes
- `revert:` Revert previous commits
- `style:` Code style changes (formatting, missing semi colons, etc.)

## Benchmarks

```bash
cd packages/json-stream-lite
pnpm bench                       # 1 MB and 10 MB inputs, best of 3
pnpm bench --sizes 0.5,2         # input sizes in MB
pnpm bench --filter readValueAsync
pnpm bench --json before.json    # save results...
pnpm bench --compare before.json # ...and show time changes against them
```

Each read path is run with whole-string, single-chunk, 64 KB and 128-byte input. Besides time and MB/s, the table shows how much work the parser did per input byte: `parse×` (bytes consumed, about 1 when nothing is re-parsed), `copy×` (bytes copied by buffer compaction) and the peak buffer size, which should stay near 100 KB for streamed input.

`test/unit/scaling.test.ts` runs the same workloads in `pnpm test` and fails if those ratios or the buffer size grow, so a change that makes parsing quadratic is caught without relying on timing. Workloads are defined in `bench/workloads.ts`.

## Pull Requests

1. Fork and create a branch
2. Make changes with tests
3. Ensure `pnpm compile` and `pnpm test` pass
4. Submit PR against `master`

## Issues

Use GitHub issue templates for bugs and feature requests.

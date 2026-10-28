# Contributors

## Maintainer

- **Brandon Reed** — creator and maintainer.

## How to contribute

The project is in the middle of its v0.2.0 foundation pass, so the shape of the code is still
moving. Issues and discussion are welcome at any time; pull requests are best held until the
release lands, because a change built on the current tree may need rework (see the
[roadmap](project.roadmap.txt) and [`refactor/07-refactor-plan.md`](refactor/07-refactor-plan.md)).

Before a change is accepted it has to pass the gates the project enforces in CI:

```sh
npm run format:check
npm run lint          # --max-warnings 0
npm run typecheck
npm run build
npm run test:coverage # per-file coverage floors, not just "the suite is green"
```

and it has to follow [`refactor/06-conventions.md`](refactor/06-conventions.md): behaviour-level
tests, no `as any` in production, no switch without a stored flag, and no figure that is not
measured.

## Contributors

This list grows as contributions land. If you have contributed and are not named here, open an
issue and you will be added.


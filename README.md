# books

Double-entry accounting for a company, in a TinyCld app on web, iOS and Android.

This is a feature package. It lives in `packages/books/` of a TinyCld clone and needs core. The package is a new start: it has one empty page. The help topics in `help/` describe the full product, which comes in later changes.

## Limits

A rebuild of the balances does one month in one transaction, which has 1,000 ms. A month of 126,000 lines took 452 ms of that time on our test machine. A server about 2 times slower refuses that month, and the report of the rebuild says so.

## Tests

Run each command in the root of the TinyCld clone.

```sh
pnpm run check --package books
pnpm run e2e packages/books/tests/books-open.spec.ts
```

Give all the spec files of a change to one `e2e` command.

## Docs

- [GLOSSARY.md](GLOSSARY.md): the terms that Books uses.
- [Terms and conditions](TERMS.md) for the Books beta.

## License

[AGPL-3.0-only](LICENSE)

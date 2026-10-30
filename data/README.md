# CMS copies for Convex

`terms.jsonl` and `pieces.jsonl` are copies of the Framer CMS **Terms** and
**Pieces** collections (exported 2026-10-25). The AI reply uses them to name the
Terms Shown for each Piece. They do not update on their own: after editing Terms
or Pieces in Framer, re-export these files and re-import:

```
npx convex import --table terms --replace -y data/terms.jsonl
npx convex import --table pieces --replace -y data/pieces.jsonl
```

`--replace` swaps the whole table, so re-running it never creates duplicates.

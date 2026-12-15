# CMS copies for Convex

`terms.jsonl` and `pieces.jsonl` are copies of the Framer CMS **Terms** and
**Pieces** collections, exported 2026-10-25. They were used to fill the Convex
`terms` and `pieces` tables for the first time.

**Do not import `pieces.jsonl` with `--replace` now.** It only has each Piece's
slug, title and Terms. Convex's `pieces` table has since gained the category,
image, creator and sample reply, and replacing the table would erase them.

To bring one Piece in line after editing it in Framer, use
`pieces:updateFromCms`, `pieces:setTermSlugs` or `archive:setPieceDetails`
(each is described in its file in `convex/`).

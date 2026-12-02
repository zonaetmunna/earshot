Earshot benchmark · 21 flows · 60 cases · repeats: 1 · 2026-12-02

> baseline-rules is a simple rule-based agent with no LLM. It drives the real browser and virtual screen reader.

| Tool / model                  | Cases | Clean done | Recall | Precision | FP rate | Outcome acc. | Req/task | Steps (mean/p90) |
| ----------------------------- | ----: | ---------: | -----: | --------: | ------: | -----------: | -------: | ---------------: |
| axe-core 4.14.1               |    60 |        n/a |    31% |      100% |      0% |          n/a |      n/a |              n/a |
| baseline-rules (no LLM)       |    60 |        62% |    31% |       46% |     19% |          65% |      0.0 |          15.9/28 |
| baseline-rules + axe (no LLM) |    60 |        62% |    46% |       56% |     19% |          65% |      0.0 |          15.9/28 |

**Per-barrier recall** (found / seeded, over all runs):

| Barrier type           | axe-core 4.14.1 | baseline-rules (no LLM) | baseline-rules + axe (no LLM) |
| ---------------------- | --------------: | ----------------------: | ----------------------------: |
| focus_trap             |        0% (0/1) |                0% (0/1) |                      0% (0/1) |
| div_as_button          |        0% (0/6) |               50% (3/6) |                     50% (3/6) |
| unlabeled_input        |      100% (3/3) |               33% (1/3) |                    100% (3/3) |
| unannounced_error      |        0% (0/2) |                0% (0/2) |                      0% (0/2) |
| unannounced_status     |        0% (0/6) |               17% (1/6) |                     17% (1/6) |
| missing_headings       |      100% (2/2) |                0% (0/2) |                    100% (2/2) |
| modal_no_focus         |        0% (0/3) |                0% (0/3) |                      0% (0/3) |
| custom_select_no_aria  |        0% (0/2) |               50% (1/2) |                     50% (1/2) |
| image_captcha          |        0% (0/1) |                0% (0/1) |                      0% (0/1) |
| icon_button_no_name    |      100% (6/6) |               83% (5/6) |                    100% (6/6) |
| wrong_reading_order    |        0% (0/1) |                0% (0/1) |                      0% (0/1) |
| label_mismatch         |       50% (1/2) |                0% (0/2) |                     50% (1/2) |
| redundant_entry        |        0% (0/2) |                0% (0/2) |                      0% (0/2) |
| date_picker_mouse_only |        0% (0/1) |              100% (1/1) |                    100% (1/1) |
| auto_moving_content    |        0% (0/1) |                0% (0/1) |                      0% (0/1) |

How to read this:

- **Clean done**: clean flows completed by the majority of repeats.
- **Recall**: seeded barriers found. **Precision**: findings on barrier pages that match a seeded barrier.
- **FP rate**: clean runs with at least one blocking finding.
- **Outcome acc.**: runs where "completed" matches the expected outcome (completable or blocked).
- **Req/task**: LLM requests per run (free tiers count requests, not money).
- axe-core scans only the start page of each case, so it cannot see barriers that appear later.
- Earshot is triage, not certification. These numbers come from our own fixture site.

# External Batch Lesson Generation Toolkit

This folder archives the whole-tree / multi-lesson checkpoint generator previously embedded in the web UI.

Keeping it here keeps the main web app focused on single-lesson learning while preserving the JSONL checkpoint format (`lt-lesson-record/v1`) and deterministic tree-key validation for offline or CLI bulk-filling workflows.

## Files
- `generation-format.js` — Deterministic tree identity (`generationTreeKey`) and structural lesson validator (`validateLessonStructure`).
- `generation.js` — Work-file packet builder, resumable JSONL checkpoint parser, and correction merge logic.

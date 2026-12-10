# SGOU Quiz Dataset: Production Handbook

Dec 10, 2026 · @Ahayas

## Overview

This handbook tells the developer how to build, on a local machine, the JSON datasets that power Practice in SGOU Scholar, and what the app must read from them. All production work happens offline: the platform ships only the finished JSON files and no pipeline, server or AI.

&#91;embedded content: data flow · local PDFs to the app, 8 steps\]

The app sees only the last two boxes; everything else stays on the developer's computer.

The work runs in three phases, in this order, because each phase builds on the one before it:

1. **Outline.** Catalogue every textbook (SLM, Self-Learning Material) as blocks, units, topics and subtopics with page numbers. This is the table of contents everything else points to.
2. **Question papers.** Transcribe past question papers, link each question to the outline node it tests, and attach answers only where a reliable source exists.
3. **Quiz.** Write source-cited questions and answers per outline node, review them, and build the quiz files.

**Starting facts (from the current catalogue)**

| Item | Count | Note |
| --- | --- | --- |
| Programmes | 37 | 17 undergraduate, 14 postgraduate, 6 four-year undergraduate |
| Courses, each with one SLM PDF | 1,308 | Keyed by course code |
| Question-paper PDFs | 1,044 | Each file is one whole paper, not one question; the number of individual questions is not yet known |
| Assignment booklets | 77 | Outside this handbook; the app v2 does not show them |
| Papers with exam date "N/A" | 62 | From the earlier audit; must be resolved or left unlabelled |
| Papers that fail to join a course by code | 39 | From the earlier audit; fix before mapping |

**The four datasets**

| Dataset | Answers | File in the build | Produced in | Reaches students as |
| --- | --- | --- | --- | --- |
| Outline | What is in this book, and on which page? | `outline/<code>.json` | Phase A | A Contents list with tap-to-jump page |
| Paper map | Which units did each past paper test? | `papers/<code>.json` | Phase B | Past-paper list per unit; practice from past questions |
| Quiz | What can a student practise, and why is the answer right? | `quiz/<code>.json` | Phase C | Chapter practice, flashcards, revision |
| Index | What exists, at which version? | `index.json` | Every build | Lets the app fetch only what changed |

**Who does what.** The dataset developer runs the scripts, writes and reviews content, and tags a release. The app developer reads the contract in this handbook, builds the screens against the sample files, and copies a release into the app. Today both roles are one person; the contract keeps them independent so either can change without the other.

**How to read this handbook.** Sections 2 and 3 set the rules and the local setup. Sections 4 to 6 are the data contract and should be read before writing any code. Sections 7 to 9 are the three production phases. Sections 10 and 11 cover checking and release. Section 12 is for the app side. Section 13 documents each script, section 14 gives the schedule and risks, and the appendix holds templates and the list of assumptions to confirm on real files.

## Principles and decisions

Eight rules decide every disagreement during production; when two conflict, the lower number wins.

1. **Evidence first.** Every outline node and every question points to a book page. No page, no publish.
2. **Nothing invented.** Headings, page numbers, question wording and keys are copied or checked, never guessed. A missing answer key is recorded as missing.
3. **Origin is always labelled.** A question copied from a past paper, a question written from a book page and a model answer written for a past question are three different origins and are never mixed under one label.
4. **Contract before content.** The JSON file shapes in sections 4 to 6 are frozen first; changing a shape later raises the schema version.
5. **Identifiers are permanent.** An id is never reused or renumbered; a fix raises `rev`, a removal sets `archived`.
6. **Reproducible.** The same inputs and the same tool versions give byte-identical outputs. Outputs are committed; PDFs are not.
7. **Small and resumable.** Work in units a person can finish in a sitting; a manifest records what is done, so a crash or a month away loses nothing.
8. **Honest coverage.** The app may say "9 of 12 units have questions". It never claims a course is fully covered.

**Decisions**

| Topic | Decision | Reason |
| --- | --- | --- |
| Where production runs | On the developer's own machine | No server, no cost, full control; the app stays static |
| What the platform receives | JSON files only | The app has no pipeline code to maintain or secure |
| Order of work | Outline, then papers, then quiz | The outline gives every later record a page and a unit to point to |
| Language | Questions follow the book's language (English or Malayalam); no automatic translation | Preserves terminology; avoids silent errors |
| Book text | Headings and page numbers are stored; paragraphs are not | Structure is low risk; the quiz uses original wording |
| Assistants | A drafting assistant may be used on the developer's machine; it has no authority | Review checks apply identically to every question |
| Answers | Shipped in the JSON, readable by anyone | Practice is self-study; no marks or ranks are recorded |
| PDFs | Kept in a git-ignored cache; fetched by a script | Large, and not ours to redistribute |

**Out of scope for this handbook:** assignment booklets, timed mock exams (the official SGOU exam pattern is not in our data and is not assumed), AI chat over books, accounts and cloud sync, automatic translation, and predicting future exam questions.

## Local setup

The toolchain is a Python project in its own folder, `quiz-data/`, next to or inside the app repository. It reads the existing catalogue files, downloads PDFs into a local cache, and writes JSON. Nothing in it is deployed.

**Tools**

| Tool | Used for | Notes |
| --- | --- | --- |
| Python 3 (a current release) | All scripts | Use a virtual environment |
| PyMuPDF | Read bookmarks, page labels, text with font sizes, page images | First choice for outline extraction |
| `jsonschema` | Validate every file against the schemas | Required in `validate` and `build` |
| `pytest` | Test the scripts and the schemas with fixtures | Run before every release |
| `httpx` or `requests` | Download PDFs politely, with resume | Delay between requests; records a SHA-256 per file |
| Tesseract with `eng` and `mal` language data, plus `pytesseract` | OCR for scanned pages only | Not used when the PDF has real text |
| A browser | The local review viewer (a single HTML page) | No server needed; opens from disk or `python -m http.server` |

Pin the versions you install in `requirements.txt` (`pip freeze`) so a later run gives the same output.

**Folder layout**

```text
quiz-data/
├── README.md
├── requirements.txt
├── config.toml                 paths, delays, versions, pilot list
├── CHANGELOG.md               one entry per dataset release
├── schemas/                   outline, paper-map, quiz, index (JSON Schema)
├── fixtures/                  small valid and invalid sample files
├── inputs/                    copies of the catalogue files (read-only)
│   ├── sgou_slm_data.json
│   ├── sgou_questions_cleaned.json
│   └── pyq_overrides.json
├── cache/                     GIT-IGNORED: PDFs, OCR output, page text
│   ├── slm/<course_code>.pdf
│   ├── papers/<paper_id>.pdf
│   └── manifest.json           url, size, sha256, fetched_at per file
├── work/                      committed; one folder per course
│   └── <course_code>/
│       ├── outline.json
│       ├── papers.json
│       ├── questions.jsonl
│       ├── review.md
│       └── notes.md
├── qd/                        the Python package (the scripts in section 13)
├── viewer/                    review-viewer.html
├── tests/
└── dist/                      GIT-IGNORED: generated release for the app
```

**First run**

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m qd catalogue            # reads inputs/, writes work/ skeletons, lists problems
python -m qd fetch --course B21EG01LC   # downloads one SLM into cache/
python -m qd outline --course B21EG01LC # draft outline, with flags
```

**config.toml**

| Key | Example | Meaning |
| --- | --- | --- |
| `catalogue_dir` | `inputs` | Where the three catalogue files are |
| `pdf_host_prefix` | `https://d198y4z1gpgoxg.cloudfront.net/` | Prepended to the stored PDF paths |
| `request_delay_seconds` | `1.5` | Pause between downloads |
| `ocr_languages` | `["eng", "mal"]` | Languages for scanned pages |
| `dataset_version` | `2026.12.0` | Written into `index.json` |
| `schema_versions` | `{outline=1, papers=1, quiz=1}` | Must match the files in `schemas/` |
| `pilot_courses` | list of course codes | Limits `build` to these until the pilot ends |

**Git rules**

- Commit `work/`, `schemas/`, `fixtures/`, `qd/`, `tests/`, `inputs/` and `viewer/`. Do not commit `cache/` or `dist/`.
- One commit per finished unit of work (one course outline, one reviewed chapter). Message form: `outline(B21EG01LC): verified, 14 nodes` or `quiz(B21EG01LC): unit 2, 18 questions verified`.
- A release is a tag, `data-2026.12.0`, with the build's `dist/` attached as a zip. Rolling back means deploying the previous zip.
- Never edit `dist/` by hand.

**Change detection.** `cache/manifest.json` stores the SHA-256 of every downloaded PDF, and each outline records the hash of the book it was made from. If SGOU replaces a file, `qd status` lists every course whose outline, papers or questions were made from the older file, so nothing is silently out of date.

**Be polite to the host.** Download only what is needed, one file at a time, with the configured delay and resume, and never re-download a file whose size and hash have not changed.

## Data contract A: the outline file

One outline file describes one textbook as a flat list of nodes linked by parent ids; the app builds the tree from the links. The file is the table of contents and the only place chapter structure is defined: every later record refers to a node id.

**Levels.** `block`, `unit`, `topic`, `subtopic`, from broad to narrow. A book may use only some of them; a child must be deeper than its parent, and a level may be skipped (a unit that goes straight to subtopics). The app follows parent links and never assumes a fixed depth. The level names are the working vocabulary and are confirmed against real books in Phase A.

**Example (illustrative titles, not from a real book)**

```json
{
  "schema": "outline/1",
  "course": "B21EG01LC",
  "title": "Reading and Writing English",
  "language": "en",
  "source": {
    "id": "SRC-B21EG01LC-SLM",
    "pdf_path": "uploads/slm/xoo9hBAB59zpMWup4on7dPTVXK1YNVDLhbCiT3Oa.pdf",
    "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
    "pdf_pages": 212,
    "page_offset": 4,
    "page_label_note": "Printed page 1 is PDF page 5; front matter is numbered in roman numerals."
  },
  "method": "bookmarks",
  "status": "verified",
  "reviewed": {"by": "dev-01", "date": "2026-12-20"},
  "nodes": [
    {"id": "n0001", "level": "block", "role": "content", "number": "1", "title": "Block title as printed", "parent": null, "order": 1,
     "printed": {"start": "1", "end": "58"}, "pdf": {"start": 5, "end": 62}},
    {"id": "n0002", "level": "unit", "role": "content", "number": "1", "title": "Unit title as printed", "parent": "n0001", "order": 1,
     "printed": {"start": "1", "end": "30"}, "pdf": {"start": 5, "end": 34}},
    {"id": "n0003", "level": "topic", "role": "content", "number": "1.1", "title": "Topic title as printed", "parent": "n0002", "order": 1,
     "printed": {"start": "3", "end": "12"}, "pdf": {"start": 7, "end": 16}},
    {"id": "n0004", "level": "subtopic", "role": "content", "number": "1.1.1", "title": "Subtopic title as printed", "parent": "n0003", "order": 1,
     "printed": {"start": "3", "end": "6"}, "pdf": {"start": 7, "end": 10}},
    {"id": "n0099", "level": "unit", "role": "back_matter", "number": null, "title": "References", "parent": null, "order": 9,
     "printed": {"start": "205", "end": "208"}, "pdf": {"start": 209, "end": 212}, "flags": ["needs_check"]}
  ]
}
```

**Fields**

| Field | Rule |
| --- | --- |
| `id` | `n` plus four digits, assigned once, never reused; fixing a node keeps its id |
| `level` | One of the four levels above |
| `role` | `content` (default), `front_matter`, `back_matter`, or `exercise` if the books contain self-check sections; only `content` and `exercise` nodes can be linked to questions |
| `number` | The numbering printed in the book ("1.2", "Unit 3"), or null if none |
| `title` | Copied exactly from the book; only runs of spaces are collapsed and contents-page leader dots are removed |
| `parent`, `order` | Parent id (null for top level) and position among siblings, starting at 1 |
| `printed` | Start and end page as printed, kept as text because front matter uses roman numerals; null when the book prints none |
| `pdf` | Start and end as 1-based PDF page numbers; required; this is what the reader opens |
| `flags` | `title_ocr`, `page_inferred`, `offset_mismatch`, `needs_check`; a verified file may keep flags that the reviewer accepted |
| `note` | Free text for the reviewer, not shown to students |

**Rules the validator enforces**

1. Ids are unique; every `parent` exists; no cycles; a child is deeper than its parent.
2. `1 <= pdf.start <= pdf.end <= source.pdf_pages` for every node.
3. A child's pages lie inside its parent's pages.
4. Siblings are in page order. Two neighbours may share a boundary page (one ends where the next starts, because units often start mid-page) but may not overlap further.
5. Where `printed.start` is a number, `pdf.start - printed.start` equals `source.page_offset`, unless the node is flagged `offset_mismatch`. A book whose offset changes (inserted plates, separate sections) is described in `page_label_note` and each differing node is flagged.
6. Titles are not empty and contain no leader dots or page numbers.
7. `status` is `verified` only when `reviewed` is present, and no node carries `needs_check`.
8. `source.sha256` equals the hash in `cache/manifest.json`; a mismatch means the book changed and the outline must be redone.

**JSON Schema (`schemas/outline.schema.json`)**

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "outline.schema.json",
  "type": "object",
  "required": ["schema", "course", "title", "language", "source", "method", "status", "nodes"],
  "additionalProperties": false,
  "properties": {
    "schema": {"const": "outline/1"},
    "course": {"type": "string", "pattern": "^[A-Za-z0-9]+$"},
    "title": {"type": "string", "minLength": 1},
    "language": {"enum": ["en", "ml", "mixed"]},
    "source": {
      "type": "object",
      "required": ["id", "pdf_path", "sha256", "pdf_pages", "page_offset"],
      "additionalProperties": false,
      "properties": {
        "id": {"type": "string"},
        "pdf_path": {"type": "string"},
        "sha256": {"type": "string", "pattern": "^[0-9a-f]{64}$"},
        "pdf_pages": {"type": "integer", "minimum": 1},
        "page_offset": {"type": ["integer", "null"]},
        "page_label_note": {"type": "string"}
      }
    },
    "method": {"enum": ["bookmarks", "contents_page", "headings", "manual", "mixed"]},
    "status": {"enum": ["draft", "flagged", "verified"]},
    "reviewed": {
      "type": "object",
      "required": ["by", "date"],
      "properties": {"by": {"type": "string"}, "date": {"type": "string", "format": "date"}}
    },
    "nodes": {"type": "array", "items": {"$ref": "#/$defs/node"}}
  },
  "$defs": {
    "node": {
      "type": "object",
      "required": ["id", "level", "title", "parent", "order", "pdf"],
      "additionalProperties": false,
      "properties": {
        "id": {"type": "string", "pattern": "^n[0-9]{4}$"},
        "level": {"enum": ["block", "unit", "topic", "subtopic"]},
        "role": {"enum": ["content", "front_matter", "back_matter", "exercise"]},
        "number": {"type": ["string", "null"]},
        "title": {"type": "string", "minLength": 1},
        "parent": {"type": ["string", "null"]},
        "order": {"type": "integer", "minimum": 1},
        "printed": {
          "type": "object",
          "additionalProperties": false,
          "properties": {"start": {"type": ["string", "null"]}, "end": {"type": ["string", "null"]}}
        },
        "pdf": {
          "type": "object",
          "required": ["start", "end"],
          "additionalProperties": false,
          "properties": {"start": {"type": "integer", "minimum": 1}, "end": {"type": "integer", "minimum": 1}}
        },
        "flags": {"type": "array", "items": {"enum": ["title_ocr", "page_inferred", "offset_mismatch", "needs_check"]}},
        "note": {"type": "string"}
      }
    }
  }
}
```

The schema checks shape only. Rules 1 to 8 need code and are implemented in `validate`.

## Data contract B: question papers and quiz files

The paper map records what past papers asked and which outline nodes they tested; the quiz file holds the questions a student practises. Both point to outline node ids, so neither can exist for a course until its outline is `verified`.

### Paper map (`papers/<course>.json`)

One file per course lists every question paper found for it, with each question transcribed exactly as printed.

```json
{
  "schema": "papers/1",
  "course": "B21EG01LC",
  "papers": [
    {
      "paper_id": "P-B21EG01LC-2023NOV-01",
      "session": "November 2023",
      "exam_date": "2023-11-15",
      "batch": "2021 admission",
      "semester": 1,
      "pdf_path": "uploads/pyq/example.pdf",
      "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
      "pdf_pages": 4,
      "status": "transcribed",
      "instructions": "Text of the paper's own instructions, exactly as printed.",
      "questions": [
        {
          "id": "QP-B21EG01LC-2023NOV-01-A03",
          "number": "3",
          "section": "A",
          "marks": 1,
          "format": "short_answer",
          "text": "Question wording exactly as printed.",
          "options": null,
          "nodes": ["n0003"],
          "node_basis": "reviewer",
          "page": {"printed": "2", "pdf": 2},
          "key": {"status": "none", "answer": null},
          "flags": []
        }
      ]
    }
  ]
}
```

| Field | Rule |
| --- | --- |
| `paper_id` | `P-<course>-<YYYYMON>-<NN>`; permanent; NN separates two papers in one session |
| `session`, `exam_date`, `batch`, `semester` | Taken from the catalogue; `exam_date` is null when the catalogue says "N/A" and the paper itself does not print a date |
| `status` | `not_started`, `partial`, `transcribed`, `unreadable`; a paper that is not `transcribed` contributes no questions |
| `instructions` | The paper's own instructions (for example how many questions to answer), copied exactly |
| `questions[].id` | `QP-<course>-<session>-<paper NN>-<section><number>`; permanent |
| `format` | `single_select`, `true_false`, `fill_blank`, `short_answer`, `paragraph`, `essay`; the format the paper itself uses; whether SGOU papers are mostly descriptive is confirmed in Phase B |
| `text`, `options` | Copied exactly as printed, including errors; a clear scan defect is repaired and the printed form kept in `note` |
| `nodes` | One or more outline node ids the question tests; at least one for every transcribed question |
| `node_basis` | `reviewer` (a person judged it) or `heading` (the question names the unit or topic) |
| `page` | Printed and PDF page of the question in the paper |
| `key` | `status` is `official`, `provisional` or `none`; `answer` is filled only when a printed or published key exists |
| `flags` | `requires_asset` (needs a figure or passage), `ambiguous`, `scan_unclear` |

### Quiz file (`quiz/<course>.json`)

The quiz file is what the app downloads. It holds only `verified` questions in a trimmed public shape; the fuller authoring record (reviewer, notes, status history) stays in `work/<course>/questions.jsonl`.

```json
{
  "schema": "quiz/1",
  "course": "B21EG01LC",
  "title": "Reading and Writing English",
  "language": "en",
  "dataset_version": "2026.12.0",
  "outline_sha256": "0000000000000000000000000000000000000000000000000000000000000000",
  "questions": [
    {
      "id": "Q-B21EG01LC-0007",
      "rev": 1,
      "node": "n0003",
      "origin": "written",
      "format": "single_select",
      "lang": "en",
      "stem": "Question text.",
      "options": [{"id": "a", "text": "Option A"}, {"id": "b", "text": "Option B"}, {"id": "c", "text": "Option C"}],
      "answer": {"option": "b"},
      "explain": "One to three sentences on why b is right.",
      "source": {"printed_page": "6", "pdf_page": 10, "locator": "1.1.1"},
      "level": "understand",
      "reset_progress": false
    },
    {
      "id": "QP-B21EG01LC-2023NOV-01-A03",
      "rev": 1,
      "node": "n0003",
      "origin": "past_paper",
      "format": "open_answer",
      "lang": "en",
      "stem": "Question wording exactly as printed.",
      "answer": {"model": "Reference answer written from the cited page.", "basis": "written_from_source"},
      "explain": "Where to read more.",
      "source": {"printed_page": "5", "pdf_page": 9, "locator": "1.1"},
      "paper": {"session": "November 2023", "number": "3", "marks": 1, "key": "none"},
      "level": "remember",
      "reset_progress": false
    }
  ]
}
```

**Formats and answer shapes**

| Format | `answer` shape | Marked by the app |
| --- | --- | --- |
| `single_select` | `{"option": "b"}` | Exact option id |
| `true_false` | `{"value": true}` | Exact truth value |
| `fill_blank` | `{"accepted": ["tragedy", "Tragedy"]}` | Match after the normalisation below |
| `flashcard` | `{"back": "text"}` | Student rates themselves: knew, partly, missed |
| `open_answer` | `{"model": "text", "basis": "written_from_source" or "official_key"}` | Student reads the reference answer and rates themselves |

`open_answer` is how descriptive past-paper questions enter the quiz. Its reference answer is written from the cited book page and reviewed; it is labelled as a model answer, never as the university's key. Where an official key exists, `basis` is `official_key`.

**Fill-in normalisation (app and validator use the same rule).** Trim, collapse runs of spaces, apply Unicode NFC, remove zero-width joiner and non-joiner characters (U+200D, U+200C) from both sides, and compare case-insensitively for Latin letters. Malayalam words that can be typed in more than one valid form list each form in `accepted`.

**Fields in the public record**

| Field | Rule |
| --- | --- |
| `id`, `rev` | Permanent id and revision number; `rev` rises on every content change |
| `node` | Outline node id; the node must have role `content` or `exercise` |
| `origin` | `written` (original wording from a book page), `past_paper` (stem copied exactly), `slm_exercise` (a question the book itself provides, if the books have them) |
| `source` | `pdf_page` is required and lies inside the node's page range; `printed_page` and `locator` are added when known |
| `explain` | Original words, never pasted from the book |
| `level` | `remember`, `understand` or `apply` |
| `paper` | Present only for `past_paper`; display details for the session and the key status |
| `reset_progress` | True only when the keyed answer or the meaning changed, so the student's saved progress for this question restarts |

**Rules the validator enforces on quiz files**

1. Every `node` exists in the course's verified outline and has role `content` or `exercise`.
2. `source.pdf_page` lies within the node's `pdf` range.
3. `single_select` has 3 to 5 options and exactly one correct option that is among them; `true_false` has no options and a boolean value.
4. `fill_blank` has at least one accepted answer, and no accepted answer is empty after normalisation.
5. A `past_paper` record matches its paper-map question word for word, and its `paper` block agrees with the paper map.
6. No two questions in a course have the same stem after case, spacing and punctuation are ignored.
7. `outline_sha256` equals the hash of the outline file used in the same build.
8. Counts in `index.json` equal the file.

## Data contract C: index, versions and compatibility

The index is the app's table of contents for the whole dataset: it lists which courses have which files, with a hash per file so the app downloads a file again only when it changed. Every build writes one.

**Release layout (`dist/`)**

```text
dist/
├── index.json
├── outline/<course>.json
├── papers/<course>.json
├── quiz/<course>.json
└── MANIFEST.sha256        every file with its SHA-256, for checking a copy
```

Only courses that have at least one dataset appear in the index; a course with no files is simply absent, and the app treats absence as "nothing here yet".

**Example (`index.json`)**

```json
{
  "schema": "index/1",
  "dataset_version": "2026.12.0",
  "built_at": "2026-12-21T10:00:00Z",
  "requires": {"outline": 1, "papers": 1, "quiz": 1},
  "courses": {
    "B21EG01LC": {
      "title": "Reading and Writing English",
      "language": "en",
      "outline": {"file": "outline/B21EG01LC.json", "sha256": "<64 hex>", "nodes": 14},
      "papers": {"file": "papers/B21EG01LC.json", "sha256": "<64 hex>", "papers": 6, "questions": 42},
      "quiz": {"file": "quiz/B21EG01LC.json", "sha256": "<64 hex>", "questions": 96, "nodes_with_questions": 9, "nodes_total": 12}
    }
  }
}
```

| Field | Meaning |
| --- | --- |
| `dataset_version` | Calendar version `YYYY.MM.patch`; shown to students on the About page as "Study data 2026.12.0" |
| `requires` | The highest schema major of each file type the build contains; the app compares it with the majors it understands |
| `courses.<code>` | Entry per course; each part (`outline`, `papers`, `quiz`) is optional |
| `sha256` | Hash of the file's exact bytes; the app asks for `<file>?h=<first 12 characters>`, so a changed file is a new URL and a cached copy is never stale |
| `nodes_with_questions`, `nodes_total` | Count of `content` nodes that have at least one question, and of all `content` nodes; the app shows "9 of 12" and never a percentage |

**Version rules**

| Change | Example | Schema major | App update needed |
| --- | --- | --- | --- |
| New optional field | Add `difficulty` to a question | Unchanged | No; the app ignores fields it does not know |
| New value in an open list | A new flag name | Unchanged | No, if the app treats unknown values as plain text |
| New format or level that changes how a question is shown | A matching question | Raised for `quiz` | Yes; older apps must hide questions of formats they do not know |
| Field removed, renamed or its meaning changed | `node` renamed | Raised | Yes |
| New course, more questions, corrected answers | Any content release | Unchanged | No |

The app must (1) ignore unknown fields, (2) skip a single question whose `format` it does not support instead of failing the file, and (3) refuse a whole file whose `schema` major is higher than it knows, with the message "Update the app to open this course." A build never emits two majors of the same file type in one release.

**Dataset version.** The patch number rises with every release. A release that only adds courses or fixes content keeps the same schema majors. The `CHANGELOG.md` entry lists courses added, questions added, revised (with reason) and archived.

**Size.** The index grows with the number of courses. If all 1,308 courses had all three files, the index would be a few hundred kilobytes (an estimate, to be measured after Phase A). If that proves too large, it can be split by programme without changing any other file; the contract's only promise is that the app reads `index.json` first.

## Phase A: producing the outline

Goal: for each course, a verified `outline/<course>.json` that lists every block, unit, topic and subtopic with its printed page and PDF page. Everything later hangs on it, so nothing moves to Phase B or C for a course until its outline is `verified`.

**Steps for one course**

1. **Fetch.** `qd fetch <course>` downloads the SLM PDF named in `sgou_slm_data.json` into `cache/pdf/<course>.pdf` and records its SHA-256. If the file is already cached with the same hash, nothing happens.
2. **Inspect.** `qd outline <course> --inspect` prints page count, whether the PDF has bookmarks, whether pages have printed-page labels, how many pages have no text layer, and the font names found. This tells you which rung of the ladder to use and whether OCR or font repair is needed.
3. **Draft.** `qd outline <course>` runs the extraction ladder below and writes `work/<course>/outline.draft.json`, with every node marked `needs_review` and carrying its `source` (which rung produced it).
4. **Review.** Open the review viewer (`qd view <course>`): the outline tree on the left, the PDF page on the right. For each node, check title, level, role and page; fix in the viewer or edit the JSON; mark the node `verified`.
5. **Validate and promote.** `qd validate <course>` must pass. Then `qd outline <course> --promote` copies the file to `qd/outline/<course>.json`, which is the committed copy.

**The extraction ladder.** The tool tries the cheapest reliable source first and falls to the next only for the nodes the earlier rung could not supply. Each node records the rung that produced it, so a reviewer knows how much to trust it.

| Rung | Source | Strength | Typical failure |
| --- | --- | --- | --- |
| 1 | PDF bookmarks (`get_toc`) | Exact titles and PDF pages; zero guessing | Missing, or flat with no levels, or bookmarks that name only chapters |
| 2 | Contents page: find the pages titled "Contents" or "Index", read lines of the form `title ... page`, and map printed pages to PDF pages using the page offset | Matches what students see in the book | Wrapped lines, dot leaders, Malayalam text that extracts badly |
| 3 | Headings by font size and weight: lines noticeably larger or bolder than body text, ranked into levels | Works with no contents page | False headings (captions, running heads); missed headings in one-size layouts |
| 4 | Manual entry in the review viewer | Always possible | Slow; use only for what remains |

&#91;embedded content: extraction ladder · 4 rungs, then review\]

The rungs run left to right; a node comes from the first rung that can supply it, and the draft records which one.

**Page offset.** Printed page numbers differ from PDF page numbers because of cover and front matter. The tool finds the offset by locating a contents entry's title on the page where it appears as a heading, then checking two more entries; the result is stored as `page_offset` on the book. If the three checks disagree (for instance a book with roman-numbered front matter and an arabic restart), the tool stops and asks the reviewer to set it. Every node with a printed page then gets its PDF page by adding the offset; a node whose computed PDF page lands on a blank or unrelated page is flagged.

**Scanned or image-only pages.** If more than a small share of a book's pages have no text layer, the book is scanned. OCR (Tesseract with `eng` and `mal`) runs only on those pages and is slow, so it is a per-course decision made at the inspect step, never automatic. OCR text is always `needs_review`, and the reviewer looks at the page image rather than trusting the extracted text.

**Malayalam text.** Some older PDFs encode Malayalam with legacy fonts, so the extracted text looks like random Latin letters or boxes even though the page looks right. The inspect step tests this by checking whether extracted lines of a page expected to be Malayalam contain Malayalam Unicode characters. If not, the course is marked `font_legacy`; the options are OCR of those pages, or typing titles by hand from the viewer. Do not try to remap legacy fonts by guess: a wrong mapping produces plausible-looking wrong titles.

**Leveling rules**

- Use the book's own words for titles and keep its numbering ("Unit 2", "2.3") in `label`, not in `title`.
- A level is used only where the book has it. A book with units and no blocks has no `block` nodes; do not invent a block to fill the shape.
- Roles: front matter (preface, how to use this book), back matter (glossary, references, answer keys) and exercise sections ("Check your progress", "Model questions") get their own roles, so the quiz coverage numbers count only `content` nodes.
- A node's `end_page` is the page before the next node of the same or higher level begins, and the last node ends at the last content page, not the last page of the PDF.
- Ids are assigned once, by the tool, as `<course>/<sequence>` in reading order, and never change. Inserting a node later takes the next free number, so reading order and id order can differ after edits; the `order` field gives the reading order.

**Quality bar for `verified`.** Every node has been seen on its page by a reviewer; titles match the book; pages are right within the node's first page; and there are no overlapping or inverted ranges. The first 10 nodes and a random 10% of the rest get a second look by a different person during the pilot.

**Time per course.** Unknown until the pilot. The plan assumes that a bookmarked book is quick, a contents-page book is moderate, and a scanned or legacy-font book is slow; Phase A of the schedule is sized only after the pilot reports real figures.

## Phase B: mapping the question papers

Goal: for each course, a verified `papers/<course>.json` that lists every past paper with its sections and questions, and ties each question to the outline node it tests. Phase B can start for a course once its outline is `verified`.

**Inputs.** `sgou_questions_cleaned.json` lists 1,044 question-paper PDFs and 77 assignments. A paper joins a course by code; 39 papers do not join and 62 have no exam date. The tool lists these in `work/join_report.md` before any extraction, and they are handled as follows.

| Case | Handling |
| --- | --- |
| Paper joins a course by code | Normal path |
| Paper does not join (39) | Listed in the join report; matched by hand to a course if the title and code clearly identify one, otherwise left out and recorded as `unjoined` |
| Exam date is N/A (62) | Kept; `exam` is stored as `null` and the paper is shown as "date unknown" |
| `UPSTREAM_MISMATCH` override | Honoured exactly as in the app's catalogue, so the paper map and the app agree on which paper belongs to which course |
| Assignments (77) | Out of scope for this release, consistent with the app, which removed assignments because of unreliable university updates |

**Steps for one course**

1. **Fetch.** `qd fetch <course> --papers` downloads that course's paper PDFs into `cache/pdf/papers/`.
2. **Inspect.** `qd papers <course> --inspect` reports, per paper, the page count, whether text extracts, and a guess at the shape: multiple choice, short answer, descriptive, or mixed.
3. **Draft.** `qd papers <course>` splits each paper into sections and questions using the heading and numbering patterns it finds ("Part A", "Section B", "1.", "(a)", marks in brackets), and writes `work/<course>/papers.draft.json`, everything `needs_review`.
4. **Link.** For each question, the tool proposes the outline node it most likely tests by matching the question's key terms to node titles and to the text on the node's pages; the reviewer confirms or changes it. A link is the paper map's whole point, so a question with no confirmed node is never `verified`.
5. **Review, validate and promote** as in Phase A.

**What is stored, and what is not.** The paper map holds, for each question: where it sits (paper, section, number), its marks, its type, the linked node, and a short `prompt` that is enough for a student to recognise the question. Whether the full question text may be republished is an open decision (see the open decisions list). Until that is settled, the build can run in two modes: `--papers=reference` keeps only the map (paper, number, marks, node, and a reworded short title written by the reviewer), and `--papers=full` also includes the exact text. The default is `reference`.

**Repeated questions.** The same question often returns across years. Each paper's question gets its own record, and the tool groups likely repeats under a shared `family` id when the text is nearly identical or the reviewer joins them. The app can then say "asked in 4 papers" for a topic, which is the most valuable signal the dataset gives. Grouping is conservative: a wrong merge hides a difference, while a missed merge only under-counts, so when unsure, leave them apart.

**Questions that cite no clear topic.** Some questions are general ("Write an essay on ...") or span a whole unit. They link to the unit node rather than a subtopic, and the validator accepts a link to any `content` node; it does not insist on the deepest level.

**Answer keys.** If a paper comes with an official key, store its answer under `official_key` with the paper reference. If there is none, the paper map holds no answer at all; answers belong to Phase C and are labelled by their origin. Never infer an answer for a paper question and present it as official.

**Quality bar for `verified`.** Every question was compared with the paper page; the number, marks and section are right; the node link was confirmed by a person; and the validator reports no duplicate numbers within a section. The tool prints a per-paper checksum of question count so that a reviewer can compare it with the number printed on the paper ("Answer any 5 of 8").

## Phase C: writing the quiz

Goal: for each course, a verified `quiz/<course>.json` of practice questions, each tied to an outline node and a source page. Phase C starts for a course once its outline is `verified`; it uses the paper map from Phase B where one exists but does not wait for it.

**Two kinds of question, never mixed.** Every question carries an `origin`, and the app shows it.

| Origin | What it is | Where the answer comes from |
| --- | --- | --- |
| `past_paper` | A question that appeared in a paper (links to the paper map) | The official key if one exists; otherwise a model answer written by a reviewer from the cited book page, with `basis` set to `written_from_source` |
| `book_derived` | A new practice question written from the book | The cited book page; the question exists only to test that page |

**Order of work inside a course.** Write in this order so the most valuable questions exist first.

1. **Past-paper questions** that are objective (multiple choice, true or false, fill in the blank). These carry the strongest signal, and an official key may exist.
2. **Past-paper descriptive questions** as `open_answer`, with a short model answer written from the book page.
3. **Book-derived questions** for content nodes that still have none, aiming for the coverage target below.
4. **Flashcards** for definitions, terms and formulas found on the cited pages.

**Coverage target for a course.** At least 3 questions for every `content` node at topic level or above, and at least one question from every past-paper question family. These are floors, not goals; a node with fewer than 3 stays `needs_review` for coverage and the report lists it.

**Rules for writing a question**

- **One page, one claim.** The question tests a fact stated on the cited page; `source.page` is the page where the answer can be checked, and `source.quote` is a short exact excerpt (at most 25 words) that proves it.
- **No outside knowledge.** If the answer needs something the book does not say, the question is not allowed. SGOU students are examined on the textbook.
- **One correct option.** For `single_select`, exactly one option is right and the others are plausible, not silly. Do not use "all of the above" or "none of the above".
- **Stem stands alone.** The question must make sense without reading the options and without reference to a figure, unless the figure is cited and is on the same page.
- **Fill in the blank accepts variants.** List real alternatives in `accepted` (spelling, plural, abbreviation). A fill-in question with one blank and a one-word answer is the safest shape; avoid blanks that could be answered by several valid words not listed.
- **Reword, do not copy.** For `book_derived`, rewrite in your own words; do not paste whole sentences from the book as stems. Quotes are for evidence, kept short.
- **Language.** Write in the course's language (`language` on the course). A bilingual course gets questions in the language of its book; translating questions is a separate later job.
- **Explanation.** Each question carries a one or two sentence `explanation` that says why the answer is right, in plain words; it is shown after the student answers.
- **Difficulty.** Optional and only if the reviewer is confident; the app never depends on it.

**Two-person rule.** The person who writes a question is not the person who sets it `verified`. In a one-person pilot the author waits at least a day and reviews with fresh eyes, and the question's `reviewed_by` records the second pass honestly (the same name twice is allowed and visible).

**Worked example (book-derived, single select)**

```json
{
  "id": "B21EG01LC/q0007",
  "origin": "book_derived",
  "format": "single_select",
  "node": "B21EG01LC/0004",
  "prompt": "Which of these best describes skimming?",
  "options": [
    {"id": "a", "text": "Reading quickly to get the general idea"},
    {"id": "b", "text": "Reading slowly to check every word"},
    {"id": "c", "text": "Reading aloud to an audience"},
    {"id": "d", "text": "Reading only the last paragraph"}
  ],
  "answer": "a",
  "explanation": "Skimming means moving quickly over a text to grasp its main idea.",
  "source": {"page": 23, "printed": "17", "quote": "skimming is reading quickly to get the general idea"},
  "status": "verified",
  "rev": 1
}
```

**Working in batches.** Write by node, not by question number: open a node's pages in the viewer, write all of that node's questions at once, and mark them in a batch. The viewer's "coverage" panel shows which nodes still have fewer than the target, so the next node to work on is always clear.

**Quality bar for `verified`.** The answer was checked against the cited page; the quote exists on that page (the validator checks this by text search when the page has a text layer); options are distinct; the explanation matches the answer; and there are no near-duplicates in the same node (the validator flags questions whose stems are more than 85% similar).

## Validation and review

The validator is the gate between authoring and release. It reads only the files in `work/` and `qd/` and the PDFs in `cache/`, changes nothing, and exits with a status the build can rely on.

**Three levels of check**

| Level | What it checks | Result of failure |
| --- | --- | --- |
| Schema | Every file matches its JSON Schema: required fields, types, allowed values | Error; file cannot be promoted |
| Integrity | Rules that span files: node ids exist, page ranges nest, question nodes exist in the outline, paper-map questions point to real papers, ids are unique and never reused, `rev` never decreases | Error |
| Evidence | The text in `source.quote` is found on `source.page` of the cached PDF; a page number is within the book; a fill-in `accepted` list is not empty | Error for `verified` questions; warning for `needs_review` |

The full rule lists are in the data contract sections (8 for the outline, 8 for the quiz); this section adds only the checks that need the PDF.

**Evidence check, in detail.** Quote search normalises both sides (trim, collapse whitespace, Unicode NFC, remove zero-width joiners, lowercase for Latin), then searches the cited page and, for a quote that crosses a page break, the next page. A quote not found on the page produces an error that names the question, the page, and the closest match found, so the reviewer can see whether the quote is wrong or the page is off by one. A page without a text layer cannot be searched; the check reports "not searchable" and the reviewer's confirmation in the viewer is the evidence, recorded in `evidence: "visual"`.

**Warnings that need a human look**

- A question whose stem is at least 85% similar to another in the same node.
- A `single_select` whose correct option is much longer than the others (a common tell).
- A fill-in answer of one or two characters.
- A node whose pages hold a lot of text and have fewer than the target number of questions.
- A course with more than a quarter of its questions `held`.

Warnings never block a build, but the release checklist asks the releaser to read the warning count and the top ten.

**Review workflow**

1. The author sets questions or nodes to `needs_review` when done.
2. The reviewer opens the viewer's review queue (`qd view <course> --queue`), which shows the item, the PDF page beside it, the evidence quote highlighted, and three buttons: verify, hold (with a reason), and send back (with a note).
3. A held item stays in the file and out of the release; the reason is a short sentence so that anyone can pick it up.
4. Verifying changes the status, stamps `reviewed_by` and `reviewed_at`, and leaves `rev` alone; editing the content raises `rev` and returns the item to `needs_review`.

**Statuses.** `verified` ships. `needs_review` and `held` do not. `archived` stays in the authoring file forever so that its id is never reused, and never ships.

**Sampling.** Beyond the second-person review, take a random sample of 5% of verified questions per course (at least 5) at release time and check each one against the book again. If more than one in twenty of the sample is wrong, the whole course goes back to the review queue. This number is a starting point to be tuned after the pilot.

**Corrections after release.** A student report or a later finding leads to a fix in the authoring file, a raised `rev`, and a line in the next release's changelog. A wrong answer that went out is fixed in the next release and listed under "Corrected" so that it is never hidden.

**Reports.** `qd report <course>` writes `work/<course>/report.md` with counts by status and format, coverage by node, warnings, and the list of nodes with no questions. `qd report --all` writes one summary across all courses; it is the page the releaser reads before building.

## Build, release and handoff

The build turns the authoring files into the public files the app reads, and the release is the short, repeatable routine that puts them into a new app version.

**What the build does**

1. Runs the validator over everything; stops on any error.
2. Keeps only `verified` items and drops authoring-only fields (`status`, `rev` history, `reviewed_by`, notes, `held` reasons, `archived` items).
3. Applies the paper mode (`reference` or `full`) to the paper map.
4. Writes each public file in a stable format: keys in a fixed order, two-space indent, UTF-8, `\n` line endings, so that a rebuild with unchanged input is byte-identical and diffs are small.
5. Computes each file's SHA-256, then writes `index.json` and `MANIFEST.sha256`.
6. Writes `CHANGELOG.md` entry text to `dist/CHANGELOG.next.md` by comparing the new files with the last release's manifest: courses added, questions added, revised and corrected, nodes added.

The build never reads the network and never edits `qd/` or `work/`.

**Release checklist**

- [ ] `qd report --all` read; warning count and top ten looked at.
- [ ] `qd validate --all` exits 0.
- [ ] Sampling check done for every course in the release (see Validation).
- [ ] Dataset version chosen (`YYYY.MM.patch`) and written to `config.toml`.
- [ ] `qd build` run; `dist/CHANGELOG.next.md` read and moved into `CHANGELOG.md`.
- [ ] Second build run; `MANIFEST.sha256` identical (reproducibility check).
- [ ] `dist/` copied to the app's `public/data/practice/` (or wherever the app reads it, see App integration).
- [ ] App built and its tests run; a manual pass on one course on a phone-sized screen.
- [ ] Offline check: open a course, switch the device to airplane mode, reload; the course still opens.
- [ ] Commit `qd/`, `dist/` and `CHANGELOG.md`; tag `data-2026.12.0`; deploy.

**What is committed.** Authoring files in `qd/` and the built `dist/` are committed; PDFs, `cache/` and `work/` drafts are not. Anyone can rebuild `dist/` from `qd/` and get the same bytes, which is how a reviewer confirms that a release contains what the authoring files say.

**Rollback.** Because every file's URL contains its hash, going back is a git revert of the release commit and a redeploy; students' cached files are replaced by the older hashes on next load. A wrong dataset is therefore never more than one redeploy away from being undone. Progress stored on the device refers to question ids, which are never reused, so rolling back never makes saved progress point at the wrong question.

**Releasing in stages.** Early releases ship one or two courses with the feature marked "Beta" in the app. A course is added to the index only when its outline is verified and it has at least 20 verified questions; a smaller course can wait for the next release rather than showing a thin experience.

**Who does what.** The developer runs the tools, builds and deploys. Reviewers set `verified`; they do not need to run a build. If the developer is also the only reviewer, the checklist still applies and the one-day gap between writing and reviewing is the substitute for a second person.

**Student-facing wording at release.** The About page states the dataset version, that questions are written from the SGOU textbooks and past papers as study aids, that they are not official SGOU material, and how to report a mistake. The exact words are a decision for the owner and are listed with the open decisions.

## App integration spec

This section is what the app side must do to use the dataset. It builds on the existing app (Vite and TypeScript PWA, `/course/<code>` route, IndexedDB offline index, Cache Storage) and adds nothing server-side.

**Where the data lives.** `dist/` is copied to `public/data/practice/`, so it is served as static files from the same host as the app. The app fetches `data/practice/index.json` first (always revalidated), then any other file by the URL `index.json` gives, including the `?h=` hash.

**New code, by folder**

| Folder | Addition |
| --- | --- |
| `src/practice/types.ts` | TypeScript types for the three file types and the index, generated from the JSON Schemas so the app and the tools cannot drift |
| `src/practice/data.ts` | Loads the index and course files; checks `schema` majors against what the app supports; skips unknown question formats; caches in the existing offline layer |
| `src/practice/engine.ts` | Builds a session (which questions, in what order), grades answers, applies the revision rule |
| `src/practice/store.ts` | IndexedDB store for progress, on the device only |
| `src/screens/practice/` | Course practice screen, session screen, results screen, "asked in papers" view |
| `src/sheets/` | A bottom sheet for the contents outline of a course, and one for a question's explanation and source |

**Routes.** `/course/<code>/practice` for the course's practice home; `/course/<code>/practice/session` for a running session; `/course/<code>/outline` for the contents. Existing routes are unchanged. A course with no practice data shows no Practice entry at all, rather than a disabled one.

**Screens and behaviour**

- **Course page.** A "Practice" row appears under the existing items when the index lists the course. It shows the question count and nothing else.
- **Contents.** The outline as an expandable tree; each node shows its printed page; a node with questions shows a small count and opens its practice. Node roles other than `content` are shown in a muted style and have no practice.
- **Practice home.** Three ways in: by contents node, "From past papers" (the paper map, grouped by family and sorted by how often asked), and "Flashcards". The coverage line reads "9 of 12 topics have questions" and never shows a percentage.
- **Session.** Ten questions by default, chosen by the revision rule and then by newest unseen. One question per screen; answer; at once show correct or not, the explanation, and a "See in book" line with the printed page. Past-paper questions show a label such as "Asked in 2023 and 2021"; book-derived ones show "Practice question".
- **Open answer.** The student writes or thinks an answer, reveals the model answer, and rates themselves "Got it" or "Missed it". The model answer shows its `basis` in words ("Official key" or "Written from the textbook").
- **Results.** Score, the missed questions, and a button to retry only those.

**Progress (on device only).** Store per question id: times seen, times correct, last result, the days on which it was answered correctly, box number and due date. The revision rule: boxes with gaps of 1, 3, 7 and 21 days; a correct answer moves up one box, a wrong one returns to box 1; a question counts as "learned" after correct answers on three different days. Because question ids are never reused, progress survives dataset updates; progress for an id missing from a newer dataset is kept but hidden. There is an export and an import of progress as a small JSON file in settings, since there are no accounts, and a "clear practice progress" button that asks for confirmation inside a dialog.

**Offline.** The practice files for a course are added to the existing offline course package, so the "Save for offline" action stores the textbook and the practice data together. A course opened without a network shows what is cached and says so plainly when a file is missing.

**Accessibility and feel.** Every answer option is a real button with a visible focus state; correct and wrong states use an icon and text in addition to colour; question text respects the user's text-size setting; Malayalam text uses the app's existing Malayalam font stack; reduced-motion users get no sliding between questions; and the whole session is usable by keyboard. Feedback after an answer appears immediately on tap, in line with the design system's response rules.

**Privacy and telemetry.** Progress never leaves the device. If the app's existing analytics are kept, only counts of sessions started and finished per course are sent, never question ids or answers, and nothing is sent when the visitor has telemetry off.

**Tests the app must have.** Unit tests for grading (each format, including fill-in normalisation and accepted variants), the revision rule, and the loader's handling of a newer schema major, an unknown format and a missing file; component tests for a session; one end-to-end test that opens a fixture course, answers a session, reloads, and finds the progress; and a test that a course missing from the index shows no Practice row. The fixtures come from the contract examples in this handbook, so the tools and the app test the same shapes.

**What the app must never do.** Rewrite or reorder question ids; show a question as official when its `origin` is not an official key; present coverage as a percentage of the syllabus; or send question content to any server.

## Tool reference

One command-line program, `qd`, written in Python and run from the `quiz-data/` folder. Every command is safe to run again: it reads inputs, writes outputs to a known place, and says what it did.

**Global options**

| Option | Meaning |
| --- | --- |
| `--config PATH` | Use another `config.toml` (default `./config.toml`) |
| `--course CODE` | Limit to one course; accepts several, or `--all` |
| `--dry-run` | Say what would be written, write nothing |
| `--verbose` | Print every decision; the default prints a summary |
| `--json` | Print the result as JSON for scripts |

**Exit codes (all commands)**

| Code | Meaning |
| --- | --- |
| 0 | Success; warnings may have been printed |
| 1 | Validation or data errors found; nothing was promoted or built |
| 2 | Bad usage: unknown option, missing course, missing config |
| 3 | Input missing: PDF not cached, catalogue file not found |
| 4 | Needs a person: an ambiguity the tool will not guess (page offset, legacy font) |

**Commands**

| Command | What it does | Reads | Writes |
| --- | --- | --- | --- |
| `qd catalogue` | Reads `sgou_slm_data.json` and `sgou_questions_cleaned.json`, joins papers to courses, applies `pyq_overrides.json`, writes the course list and the join report | `inputs/` | `work/courses.json`, `work/join_report.md` |
| `qd fetch <course>` | Downloads the SLM (or `--papers` the papers) to the cache and records hashes; skips files already cached with the same hash | `work/courses.json` | `cache/pdf/`, `cache/hashes.json` |
| `qd outline <course>` | `--inspect` reports the PDF's shape; otherwise runs the extraction ladder and writes a draft; `--promote` copies a verified draft to `qd/outline/` | PDF, draft | `work/<course>/outline.draft.json`, `qd/outline/<course>.json` |
| `qd papers <course>` | Same pattern for the paper map: `--inspect`, draft, `--promote` | PDFs, outline | `work/<course>/papers.draft.json`, `qd/papers/<course>.json` |
| `qd quiz <course>` | `--new` creates an empty quiz file with the right header; `--promote` copies a reviewed draft; the writing itself happens in the viewer or an editor | outline, papers | `work/<course>/quiz.draft.json`, `qd/quiz/<course>.json` |
| `qd view <course>` | Starts the local review viewer on `127.0.0.1` and opens a browser; `--queue` opens the review queue | PDF, drafts, `qd/` | Edits drafts only, through the viewer's save button |
| `qd validate` | Runs schema, integrity and evidence checks | `work/`, `qd/`, PDFs | Nothing |
| `qd report` | Writes the course report or `--all` the summary | `qd/`, `work/` | `work/<course>/report.md`, `work/summary.md` |
| `qd build` | Validates, then writes `dist/` as described in Build and release | `qd/` | `dist/` |
| `qd status` | One line per course: phase reached, counts by status, last change | `qd/`, `work/` | Nothing |

**Options that matter**

- `qd outline --ocr` runs OCR on pages without a text layer; it is never on by default.
- `qd outline --offset N` sets the page offset by hand.
- `qd papers --link-auto` proposes node links; without it every link is empty for the reviewer.
- `qd build --papers=reference|full` selects the paper mode.
- `qd build --only CODE...` builds a subset; the index then lists only those courses, so it is for testing, not release.
- `qd validate --strict` treats warnings as errors; useful in CI if one is added later.

**The review viewer.** A single local page served by `qd view`, bound to `127.0.0.1` only, using no external network. Left, the outline tree or the question list; right, the PDF page image, rendered by the tool at a readable size; below, the editable record. It keeps no state of its own: saving writes the draft file, and closing it loses nothing. It never edits `qd/` directly; promotion is always a command.

**Config (`config.toml`).** Paths to the inputs and the cache; the dataset version; default language; the paper mode; OCR languages; and the similarity threshold for duplicate warnings. Defaults are in the file written by `qd init`, and each key is explained there in a comment. Settings that change results (paper mode, version) are recorded in the build's `MANIFEST.sha256` header so that a build can be reproduced.

**Libraries.** PyMuPDF for reading PDFs and rendering page images; `jsonschema` for validation; Tesseract through `pytesseract` only when OCR is needed; a small standard-library HTTP server for the viewer. Anything beyond these is added only with a reason written in the changelog of the tools.

**Tool tests.** The tools ship with fixtures: one tiny synthetic PDF with bookmarks, one with only a contents page, one with only styled headings, one scanned page, and one with a legacy-font fake. Tests assert the outline each should produce, that the validator rejects each of the failure files in the contract sections, and that two builds of the same input are byte-identical. These tests use synthetic files only; behaviour on real SGOU books is covered by the pilot, not by tests, until real samples are available.

## Schedule, risks and open decisions

**Schedule.** The plan has five stages. Durations are in weeks of part-time work by one developer and are estimates; the pilot's measured times replace them before stage 4 is scheduled.

| Stage | Work | Weeks | Done when |
| --- | --- | --- | --- |
| 1 | Tools skeleton: schemas, fixtures, `qd validate`, `qd build`, synthetic-PDF tests | 2 | Fixture course builds and validates; two builds are byte-identical |
| 2 | Phase A tooling on real books: inspect, ladder, viewer; first outlines for the pilot courses | 2 | Pilot outlines `verified`; real time per course known |
| 3 | Phases B and C for the pilot, and the app's practice screens against fixtures | 3 | One pilot course practises end to end in a local build |
| 4 | Pilot release (Beta), then scale outlines, papers and questions course by course | measured | Release checklist passes; the first student feedback read |
| 5 | Widen: more programmes, translations, further question formats if wanted | open | Decided from the pilot's results |

Stages 1 and 3's app work can run in parallel because both use the same fixtures.

&#91;embedded content: schedule · 5 stages, in order of work\]

Only stages 1 to 3 carry week estimates; the later stages wait for the pilot's measured times.

**Pilot.** A small set of courses chosen to test the hard cases: one clean English book with bookmarks, one with a contents page only, one Malayalam course, one with past papers that include an official key. Six to eight courses test more cases; four is faster. This is one of the open decisions below.

**Risks**

| Risk | Likelihood | Effect | Response |
| --- | --- | --- | --- |
| Real SLM structure differs from the assumptions here (no bookmarks, odd levels, scanned pages) | High | Phase A takes longer than planned | Inspect first; the ladder's last rung is manual; the pilot measures real time before the schedule is fixed |
| Malayalam PDFs use legacy fonts | Medium | Extracted titles are unusable | Detect at inspect; OCR those pages or type titles by hand; never remap fonts by guess |
| Past papers cannot be republished as text | Unknown | Paper map shows references only | Build supports `reference` mode; wording is rewritten by reviewers |
| Wrong answers reach students | Medium | Loss of trust | Evidence quote per question, two-person rule, 5% sampling, corrections listed in each changelog |
| Volume exceeds reviewer time | High | Dataset stays thin | Release by course; coverage is shown honestly as counts; question floor per course |
| Some papers do not join to a course | Known (39) | Missing papers | Join report; manual matching for clear cases; the rest recorded as `unjoined` |
| The university changes a PDF after outline was verified | Low | Pages shift | Source hash recorded; `qd fetch` flags a changed hash and `qd validate` warns until the outline is rechecked |
| Tools not tested on real books | Certain until samples exist | Surprises in stage 2 | Samples are requested; stage 2 is sized to absorb them |

**Open decisions.** Each needs an answer from the owner; the handbook says what is assumed until then.

| # | Decision | Assumed until decided |
| --- | --- | --- |
| 1 | Pilot size: 4 or 6–8 courses, and which | 6 courses chosen for variety |
| 2 | May full past-paper question text be republished? Whether the university permits it | No; `reference` mode only |
| 3 | Who reviews, and how many people | The developer, with a day's gap, until others join |
| 4 | Dataset licence for the released JSON | Not set; ship without a licence statement and decide before wider sharing |
| 5 | Location of the tools: a folder inside the app repo or a separate repo | Separate folder `quiz-data/` inside the repo, with `dist/` as the only coupling |
| 6 | Language of questions for bilingual courses | The language of the cited book |
| 7 | About-page wording about status and unofficial material | Draft in the appendix |
| 8 | Whether to publish the authoring files (`qd/`) publicly or only `dist/` | Only `dist/` is deployed; `qd/` is committed but is not served |

## Appendix

**A. Schemas.** The outline schema is in the Data contract A section. The three below complete the set. They are written for JSON Schema draft 2020-12 and kept deliberately loose on optional fields so that adding a field is not a breaking change.

`papers.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "papers",
  "type": "object",
  "required": ["schema", "course", "papers"],
  "properties": {
    "schema": {"const": "papers/1"},
    "course": {"type": "string"},
    "papers": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["id", "source_url", "sections"],
        "properties": {
          "id": {"type": "string"},
          "exam": {"type": ["string", "null"]},
          "source_url": {"type": "string"},
          "sections": {
            "type": "array",
            "items": {
              "type": "object",
              "required": ["name", "questions"],
              "properties": {
                "name": {"type": "string"},
                "questions": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "required": ["id", "number", "node", "status"],
                    "properties": {
                      "id": {"type": "string"},
                      "number": {"type": "string"},
                      "marks": {"type": ["number", "null"]},
                      "type": {"enum": ["objective", "short", "descriptive", "mixed"]},
                      "node": {"type": "string"},
                      "family": {"type": "string"},
                      "prompt": {"type": "string"},
                      "official_key": {"type": "string"},
                      "status": {"enum": ["verified", "needs_review", "held", "archived"]},
                      "rev": {"type": "integer", "minimum": 1}
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
```

`quiz.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "quiz",
  "type": "object",
  "required": ["schema", "course", "questions"],
  "properties": {
    "schema": {"const": "quiz/1"},
    "course": {"type": "string"},
    "questions": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["id", "origin", "format", "node", "prompt", "source", "status", "rev"],
        "properties": {
          "id": {"type": "string"},
          "origin": {"enum": ["past_paper", "book_derived"]},
          "format": {"enum": ["single_select", "true_false", "fill_blank", "flashcard", "open_answer"]},
          "node": {"type": "string"},
          "paper_question": {"type": "string"},
          "prompt": {"type": "string"},
          "options": {
            "type": "array",
            "items": {"type": "object", "required": ["id", "text"]}
          },
          "answer": {},
          "accepted": {"type": "array", "items": {"type": "string"}},
          "basis": {"enum": ["official_key", "written_from_source"]},
          "explanation": {"type": "string"},
          "source": {
            "type": "object",
            "required": ["page"],
            "properties": {
              "page": {"type": "integer", "minimum": 1},
              "printed": {"type": "string"},
              "quote": {"type": "string", "maxLength": 300}
            }
          },
          "status": {"enum": ["verified", "needs_review", "held", "archived"]},
          "rev": {"type": "integer", "minimum": 1}
        }
      }
    }
  }
}
```

`index.schema.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "index",
  "type": "object",
  "required": ["schema", "dataset_version", "built_at", "requires", "courses"],
  "properties": {
    "schema": {"const": "index/1"},
    "dataset_version": {"type": "string", "pattern": "^\\d{4}\\.\\d{2}\\.\\d+$"},
    "built_at": {"type": "string"},
    "requires": {
      "type": "object",
      "required": ["outline", "papers", "quiz"],
      "additionalProperties": {"type": "integer", "minimum": 1}
    },
    "courses": {
      "type": "object",
      "additionalProperties": {
        "type": "object",
        "required": ["title", "language"],
        "properties": {
          "title": {"type": "string"},
          "language": {"type": "string"},
          "outline": {"$ref": "#/$defs/part"},
          "papers": {"$ref": "#/$defs/part"},
          "quiz": {"$ref": "#/$defs/part"}
        }
      }
    }
  },
  "$defs": {
    "part": {
      "type": "object",
      "required": ["file", "sha256"],
      "properties": {
        "file": {"type": "string"},
        "sha256": {"type": "string", "pattern": "^[0-9a-f]{64}$"}
      }
    }
  }
}
```

**B. Per-course tracker.** Copy one row per course into `status.md` or read it from `qd status`.

| Course | Language | Fetch | Outline | Papers | Quiz (verified / target) | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| B21EG01LC | en | done | verified | draft | 0 / 36 | Bookmarks present |

**C. Checklists**

- **Starting a course:** PDF fetched and hash recorded; inspect output read; rung chosen; OCR and legacy-font decisions written down in the tracker.
- **Finishing an outline:** every node seen on its page; roles set; page offset confirmed by three entries; validator passes; promoted.
- **Finishing a paper map:** paper count matches the catalogue; each paper's question count matches its cover instruction; every question linked to a confirmed node; families checked for wrong merges.
- **Finishing a quiz:** coverage floors met; every `verified` question has a quote found on its page; at least one second-person pass; sampling done; report read.

**D. About-page wording (draft for the owner).** "Practice questions are study aids written from SGOU's textbooks and past question papers. They are not issued by Sreenarayanaguru Open University and may contain mistakes. Always check the textbook. Found a mistake? Tell us on the Feedback page, with the question's number."

**E. Glossary**

| Term | Meaning |
| --- | --- |
| SLM | Self-Learning Material: the university's textbook PDF for a course |
| PYQ | A past question paper (a whole PDF, not one question) |
| Outline | The book's table of contents as structured data, down to subtopics |
| Node | One entry of an outline: a block, unit, topic or subtopic |
| Paper map | The list of papers, sections and questions tied to outline nodes |
| Family | A group of questions that are the same question asked in different papers |
| Origin | Whether a question came from a past paper or was written from the book |
| Evidence | The page and short quote that prove a question's answer |
| Dataset version | The calendar version of a release of all three file types |
| Schema major | The first number of a file's `schema` value; a rise means the app must be updated |

**F. Assumptions to verify on real files.** Each item is stated in the handbook as a working assumption; the first real samples should settle it.

1. SLM PDFs have bookmarks, or at least a contents page, in most courses.
2. Pages have printed numbers, and the offset from PDF pages is constant after the front matter.
3. Text extracts cleanly for English; Malayalam uses Unicode fonts rather than legacy ones.
4. Course codes are unique across programmes, so a code identifies one book.
5. SGOU papers include objective or short-answer questions, not only long essays, and some come with an official key.
6. Books contain self-check exercises that can be treated as `exercise` nodes.
7. The university permits study-aid use of paper text.
8. The number of papers that fail to join (39) and have no date (62) is stable when the catalogue is regenerated.

One caveat applies to the whole handbook: the tools and schemas here were designed against the catalogue files and the app's code. They have not been run against real SLM or paper PDFs, because the sandbox could not reach the PDF host. Treat stage 2 of the schedule as the first real test.

---

name: add-a-wiki
title: Add a wiki
description: How to let the assistant read another wiki, such as a lab or repository wiki, and check that it works.
kind: task
page: /settings
related: [settings, assistant, citations-and-sources]
---

# Add a wiki

The [[assistant]] reads these help docs. It can read other wikis of the same format too, and cites
a note with the wiki's label and version ([[citations-and-sources]]).

## Steps

1. Mount the wiki's folder into the container, read-only. This is done in your deployment
   configuration, not in the app. The deployer's guide is `docs/wikis.md`.
2. Open [[settings]], choose the Sources tab and open "Wikis".
3. Choose "Add wiki".
4. Fill in "Name" (lower-case words with hyphens, for example lab-wiki), "Label", and "Folder", the
   path of the mounted folder inside the container.
5. Under "Version" choose "Newest note's modification time", or "Fixed text" and give the text.
6. Choose "Save wiki".

The wiki appears in the table at once, with its origin, the number of notes, its version and any
problems. The assistant reads it on its next turn.

## Check that it works

Ask the assistant a question the wiki answers, for example "What does the lab wiki say about the
boot order?". The answer should cite a note of that wiki.

If a wiki's line says "Cannot be read", the folder is not where the "Folder" field says: check the
mount. If it says "1 problem" or more, the wiki is read; open its "Edit" to see the notes to fix.

## Change or remove a wiki

Each wiki is one line. Open "Edit" on it: there you change the wiki's settings, switch it with
"Disable" and "Enable", and use "Remove" to drop a wiki you added in the app. A wiki that comes from
the deployment's wikis file shows "Reset" in "Edit" instead, which returns it to the file's values.
The folder itself is never touched.

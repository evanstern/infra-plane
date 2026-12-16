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

If the table says "cannot be read", the folder is not where the "Folder" field says: check the
mount. If it says "problems", the wiki is read and the table lists the notes to fix.

## Change or remove a wiki

"Edit" changes a wiki's settings, "Disable" and "Enable" switch it, and "Remove" drops a wiki you
added in the app. A wiki that comes from the deployment's wikis file shows "Reset" instead, which
returns it to the file's values. The folder itself is never touched.

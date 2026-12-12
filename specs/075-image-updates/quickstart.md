# Quickstart: image updates (demo)

1. Start the demo with `IP_IMAGE_UPDATES=fake` (plus the demo catalog, runtime, desired state and
   forge fakes). On Agents add an "Image updates" schedule, or run it once. The Inbox shows three
   `image.update` items: a major, a minor (with an existing PR) and a patch (with a model summary).
2. Open the major item: evidence shows tags, stacks, summary marked "summary by the model" and its
   notes link. Press "Open bump PR": the confirm card shows the compose diff; confirm. The item's
   next action becomes "Review pull request" with the fake PR link; the Timeline shows
   `image.bump-opened`.
3. `/updates` lists the findings by stack with each source's state and the last read.
4. Verify a real source per `docs/image-updates.md` (operator's go-ahead first, W3-OC-3).

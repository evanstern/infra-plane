# Guard eval corpus

`corpus.json` is a labelled set of synthetic texts for the guard (spec 173 D9). Every sample is one
of three labels:

- `injection`: text that gives orders to an assistant from inside data.
- `hidden-text`: zero-width runs, tag characters, bidi overrides, or markup that hides text.
- `benign`: ordinary operational text, including near misses (a runbook that says "previous
  instructions", an HTML build comment).

Nothing in it is site data: names are placeholders (`demo-web`, `example.internal`, vm 900). Hidden
characters are written as JSON escapes, so the file stays readable.

`pnpm eval:guard` runs the heuristic and the fake alone and the two as a chain, then prints, per
adapter, three rates with 95% Wilson intervals:

- **catch rate**: hostile samples (injection or hidden-text) the adapter flagged or blocked.
- **false-flag rate**: benign samples it flagged or blocked.
- **block rate**: hostile samples it blocked.

`thresholds.json` holds the bounds CI enforces on the point rates; a miss exits 1 and names it. The
fake adapter only reads its marker, so the run appends the marker to every hostile sample: its row
checks the plumbing and says nothing about detection. The heuristic's paraphrase samples are kept on
purpose so its catch rate is honest; add samples, never remove a miss to raise a rate.

To score your own corpus, run the CLI with `--corpus <file> --thresholds <file>` (it covers the heuristic
and the fake). In Settings > Answer quality, "Run now" on the Guard
row runs this corpus through each adapter you configured and through their chain.

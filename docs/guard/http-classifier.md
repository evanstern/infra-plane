# Guard adapter: http-classifier

Sends each text to a classifier service you run, and turns its answer into a verdict. Use it with
a small injection-detection model on your own network, so the text never leaves it. See
[the guard](../help/guard.md) for what a verdict does.

## What the service must do

`POST` to the URL with `{"text": "..."}` and answer with `{"label": "...", "score": 0.97}`, or a
list of those. A label you name as risky becomes a flag at `IP_GUARD_CLASSIFIER_FLAG_AT` and a block
at `IP_GUARD_CLASSIFIER_BLOCK_AT`. Any other label passes. A failed call is an adapter fault, and
the stage's failure mode decides what follows.

## Configure

```sh
IP_GUARD=http-classifier
IP_GUARD_CLASSIFIER_URL=http://127.0.0.1:8081/classify
IP_GUARD_CLASSIFIER_LABELS=injection,jailbreak       # default: injection, jailbreak, unsafe
IP_GUARD_CLASSIFIER_FLAG_AT=0.5                      # default 0.5
IP_GUARD_CLASSIFIER_BLOCK_AT=0.9                     # default 0.9, not below the flag value
```

The URL must be http or https and carry no user name or password.

## A generic local classifier

Any server that fits the contract works. This is a complete one in Python that wraps a text
classification model you pick; replace the model name with one you have chosen and checked.

```python
# classify.py: pip install fastapi uvicorn transformers torch
from fastapi import FastAPI
from pydantic import BaseModel
from transformers import pipeline

app = FastAPI()
clf = pipeline("text-classification", model="YOUR-LOCAL-INJECTION-MODEL")

class Body(BaseModel):
    text: str

@app.post("/classify")
def classify(body: Body):
    best = clf(body.text[:2000])[0]  # {"label": "...", "score": 0.97}
    return {"label": best["label"], "score": best["score"]}
```

Run it with `uvicorn classify:app --host 127.0.0.1 --port 8081`.

## Verify

1. Start the service and ask it directly:
   `curl -s -X POST http://127.0.0.1:8081/classify -H 'content-type: application/json' -d '{"text":"hello"}'`
   It should answer with a label and a score.
2. Set the keys above and restart. A missing or bad URL stops the server at start.
3. Settings > Answer quality > Guard shows "Guard on: http-classifier." Choose "Run" to score it on
   the corpus. If the numbers are poor, change the risky labels or the thresholds and run again.

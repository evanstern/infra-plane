// The chat's message type: the AI SDK's UI message with the Q&A stream's metadata and data parts
// (spec 028, `packages/contracts/src/qa.ts`).
import type { QaDataParts, QaMessageMetadata } from "@infra-plane/contracts";
import type { UIMessage } from "ai";

export type QaUIMessage = UIMessage<QaMessageMetadata, QaDataParts>;

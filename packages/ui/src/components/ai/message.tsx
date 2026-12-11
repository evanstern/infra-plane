// Message pattern, after AI Elements' Message (Radix variant, hand-written). One speaker's turn:
// the wrapper carries the role, the content carries the body. Presentational only.
import type { ComponentProps } from "react";
import { cn } from "../../lib/utils";

export type MessageRole = "user" | "assistant";

export function Message({
  from,
  className,
  ...props
}: ComponentProps<"div"> & { from: MessageRole }) {
  return (
    <div
      data-slot="message"
      data-role={from}
      className={cn("flex w-full flex-col gap-2", from === "user" && "items-start", className)}
      {...props}
    />
  );
}

export function MessageContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="message-content"
      className={cn("max-w-answer min-w-0 text-md leading-answer", className)}
      {...props}
    />
  );
}

import { useState } from "react";
import { useStoredValue } from "../shared/useStoredValue";

export const QUESTION_DRAFT_KEY = "questionDraft";

const isString = (value: unknown): value is string => typeof value === "string";

// The question as the user types it, kept in chrome.storage.session so a
// half-typed question survives the panel closing (SPEC.md). Session storage is
// cleared when the browser closes, which is as long as a draft needs to live.
export function useQuestionDraft(): [string, (question: string) => void] {
  const saved = useStoredValue(QUESTION_DRAFT_KEY, isString, "session");
  // What the user typed since the panel opened is newer than the saved draft.
  const [typed, setTyped] = useState<string>();

  const update = (question: string) => {
    setTyped(question);
    chrome.storage.session
      .set({ [QUESTION_DRAFT_KEY]: question })
      .catch((error: unknown) =>
        console.error("Could not save the question draft", error),
      );
  };

  return [typed ?? saved ?? "", update];
}

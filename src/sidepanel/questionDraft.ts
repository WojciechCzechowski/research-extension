import { useEffect, useRef, useState } from "react";

export const QUESTION_DRAFT_KEY = "questionDraft";

// The question as the user types it, kept in chrome.storage.session so a
// half-typed question survives the panel closing (SPEC.md). Session storage is
// cleared when the browser closes, which is as long as a draft needs to live.
export function useQuestionDraft(): [string, (question: string) => void] {
  const [question, setQuestion] = useState("");
  const typed = useRef(false);

  useEffect(() => {
    let current = true;
    chrome.storage.session
      .get(QUESTION_DRAFT_KEY)
      .then((items) => {
        const draft = items[QUESTION_DRAFT_KEY];
        // Whatever the user typed meanwhile is newer than the saved draft.
        if (current && !typed.current && typeof draft === "string") {
          setQuestion(draft);
        }
      })
      .catch((error: unknown) =>
        console.error("Could not restore the question draft", error),
      );
    return () => {
      current = false;
    };
  }, []);

  const update = (next: string) => {
    typed.current = true;
    setQuestion(next);
    chrome.storage.session
      .set({ [QUESTION_DRAFT_KEY]: next })
      .catch((error: unknown) =>
        console.error("Could not save the question draft", error),
      );
  };

  return [question, update];
}

import { useRef, useState } from "react";
import { authFetch } from "../data/authFetch";
import "./TroubleshootingAssistant.css";

export default function TroubleshootingAssistant({
  title,
  description,
  onSolved,
}) {
  const [result, setResult] = useState(null);
  const [checking, setChecking] = useState(false);
  const requestNumber = useRef(0);

  // Results apply only to the text that was checked.
  const signature = JSON.stringify([title, description]);

  const currentResult =
    result?.signature === signature ? result : null;

  async function checkSuggestions() {
    const currentRequest = ++requestNumber.current;
    const checkedSignature = signature;

    setChecking(true);
    setResult(null);

    try {
      const response = await authFetch(
        "http://localhost:3001/api/troubleshooting",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title,
            description,
          }),
        },
      );

      const data = await response.json();

      // Ignore an older response if a newer check was started.
      if (currentRequest !== requestNumber.current) return;

      setResult({
        signature: checkedSignature,
        suggestions: response.ok ? data.suggestions : [],
        message: data.message,
        error: !response.ok,
        dismissed: false,
      });
    } catch {
      if (currentRequest !== requestNumber.current) return;

      setResult({
        signature: checkedSignature,
        suggestions: [],
        message:
          "Suggestions are unavailable. You can still submit your ticket.",
        error: true,
        dismissed: false,
      });
    } finally {
      if (currentRequest === requestNumber.current) {
        setChecking(false);
      }
    }
  }

  function continueWithTicket() {
    setResult((previous) =>
      previous
        ? {
            ...previous,
            dismissed: true,
          }
        : previous,
    );
  }

  return (
    <section
      className="troubleshooting-assistant"
      aria-labelledby="troubleshooting-heading"
    >
      <h3 id="troubleshooting-heading">
        Try a Quick Fix
      </h3>

      <p>
        Get troubleshooting suggestions based on your issue.
        You can skip this and submit your ticket anytime.
      </p>

      <button
        type="button"
        onClick={checkSuggestions}
        disabled={
          checking ||
          (!title.trim() && !description.trim())
        }
      >
        {checking ? "Checking..." : "Suggest Fixes"}
      </button>

      {currentResult && (
        <div aria-live="polite">
          <p role={currentResult.error ? "alert" : undefined}>
            {currentResult.dismissed
              ? "You can now submit your ticket below."
              : currentResult.message}
          </p>

          {!currentResult.dismissed && (
            <>
              {currentResult.suggestions.map((suggestion) => (
                <div
                  key={suggestion.id}
                  className="troubleshooting-suggestion"
                >
                  <h4>{suggestion.title}</h4>
                  <p>{suggestion.reason}</p>

                  <ol>
                    {suggestion.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>
              ))}

              {currentResult.suggestions.length > 0 && (
                <div className="troubleshooting-actions">
                  <button
                    type="button"
                    onClick={onSolved}
                  >
                    Issue Solved
                  </button>

                  <button
                    type="button"
                    onClick={continueWithTicket}
                  >
                    Continue With Ticket
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
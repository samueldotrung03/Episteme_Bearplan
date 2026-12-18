/** User-facing sentences for extension route failures. */

export function explainFailure(
  status: number | null,
  code: string | null,
  kind: "network" | "timeout" | "http" = status == null ? "network" : "http",
): string {
  if (kind === "timeout" || status === 504 || code === "ai_timeout") {
    return "The draft took too long and was stopped. Try again, or write this answer yourself.";
  }
  if (code === "ai_incomplete") {
    return "The local model did not finish the draft. Try a shorter instruction, or write this answer yourself.";
  }
  if (status === 503 || code === "ai_unavailable") {
    return "Local AI is unavailable. Start Ollama with qwen3 on this Mac, then draft again.";
  }
  if (kind === "network" || status == null) {
    return "BearPlans is not running. Start the app on this Mac, then try again.";
  }
  if (status === 401 || code === "extension_unpaired") {
    return "This extension is not paired. In BearPlans, open the job helper and copy a new token into the extension options.";
  }
  if (status === 403 || code === "cross_origin") {
    return "BearPlans refused this request. Reload the extension and try again.";
  }
  if (status === 413 || status === 422) {
    return "BearPlans could not accept this page. Shorten the text, or scan again.";
  }
  return "BearPlans could not complete that. Check that the app is running and try again.";
}

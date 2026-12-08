export type ResendBookingEmail = {
  from: string;
  to: string[];
  subject: string;
  text: string;
};

export async function sendResendBookingEmail(apiKey: string, retryKey: string, email: ResendBookingEmail) {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": retryKey
      },
      body: JSON.stringify(email),
      signal: AbortSignal.timeout(10_000),
      redirect: "error"
    });
    if (response.status >= 500 || response.status === 429) return "retry";
    if (!response.ok && response.status !== 409) return "failed";

    // Read only the fields needed for classification. Never persist or log the response.
    const result = await response.json() as { id?: unknown; name?: unknown } | null;
    if (response.ok) return typeof result?.id === "string" && result.id ? "accepted" : "retry";
    return result?.name === "concurrent_idempotent_requests" ? "retry" : "failed";
  } catch {
    return "retry";
  }
}

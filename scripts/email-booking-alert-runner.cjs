// Plesk scheduled task. Provide its configuration through the private environment.
async function run(env = process.env) {
  const secret = env.EMAIL_BOOKING_ALERT_JOB_SECRET;
  const base = new URL(env.NEXT_PUBLIC_APP_URL);
  if (!secret || secret.length < 32 || base.protocol !== "https:" || base.username || base.password) {
    throw new Error("Email booking alert runner is not configured.");
  }
  const response = await fetch(new URL("/api/jobs/email-booking-alerts", base), {
    method: "POST", headers: { "x-clinical-job-secret": secret },
    redirect: "error", signal: AbortSignal.timeout(60_000)
  });
  if (!response.ok || !(await response.json()).ok) throw new Error("Email booking alerts require attention.");
  console.log("Email booking alert job completed.");
}
if (require.main === module) run().catch(() => {
  console.error("Email booking alerts unavailable; inspect aggregate job status.");
  process.exitCode = 1;
});
module.exports = { run };

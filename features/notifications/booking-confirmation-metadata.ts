import { bookingEmailAlertMetadata } from "./email-booking-alert";
import { bookingLineAlertMetadata } from "./line-booking-alert";

export function bookingConfirmationMetadata(input: Parameters<typeof bookingLineAlertMetadata>[0], now: Date) {
  return {
    ...bookingLineAlertMetadata(input, now),
    ...bookingEmailAlertMetadata(input, now)
  };
}

/** Errors that carry an HTTP status and a message that is safe to show to the customer/admin. */
export class OrderError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

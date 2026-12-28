/** A refund that was not made, with the HTTP status and a message fit for the operator. */
export class RefundError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

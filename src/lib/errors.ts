/** Expected business-rule failure. Its message is safe to show to the user. */
export class DomainError extends Error {
  readonly code: string;
  constructor(message: string, code = "DOMAIN_ERROR") {
    super(message);
    this.name = "DomainError";
    this.code = code;
  }
}

export class NotFoundError extends DomainError {
  constructor(what = "Record") {
    super(`${what} was not found.`, "NOT_FOUND");
    this.name = "NotFoundError";
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = "You do not have permission to perform this action.") {
    super(message, "FORBIDDEN");
    this.name = "ForbiddenError";
  }
}

export class UnauthenticatedError extends DomainError {
  constructor() {
    super("Your session has expired. Please sign in again.", "UNAUTHENTICATED");
    this.name = "UnauthenticatedError";
  }
}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new DomainError(message);
}
